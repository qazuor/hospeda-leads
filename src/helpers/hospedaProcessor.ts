import {sql,type Kysely,type Transaction,type Updateable} from 'kysely';
import {db} from './db';
import type {DB,HospedaClients} from './schema';
import {hospedaLinkHook} from './hospedaLinking';
import {SUBSCRIPTION_LOST_STATUSES} from './hospedaLinkRules';
import {reconcileAfterHospedaEvent,sweepReimputationGrace} from './earningsLedger';
import {localDay} from './workDates';
import {requestHospedaCatalogRefresh,runRequestedCatalogRefresh} from './hospedaCatalog';
import {HOSPEDA_PERSONAL_DATA_TYPES,hospedaVerticals,isPseudonymisedData,parseHospedaEventData,planRefSchema,pseudonymiseEventData,type HospedaEnvelope,type HospedaEvent,type HospedaVertical,type PlanRef} from './hospedaContract';

/**
 * Spec 113 §Recepción de eventos (phase 1a): processes stored Hospeda events into the projections (`hospeda_users`, `hospeda_listings`,
 * `hospeda_clients`, `hospeda_payments`). One processor at a time (`pg_advisory_xact_lock`), one transaction per event, in seq order.
 * A failing event records `process_error` (a processed one may keep a readable `process_note` of what phase 1b skipped), retries with backoff and blocks only the later events of its subject (user + vertical);
 * after `HOSPEDA_MAX_ATTEMPTS` it stays failed until an admin reprocesses or skips it. A historical (backfill) event waits only for earlier
 * historical events of its subject (and for a pending live `account.closed`): the backfill numbers it after live events that may be
 * waiting for it, such as the refund of a pre-capture credit, so waiting for them would deadlock. If a historical event does depend on a
 * stuck live one, it retries like any other. A new credit gives fresh attempts to the events of its subject waiting for it.
 * Projections follow occurred_at and the natural key of each fact, never the arrival order, so a late or historical event never
 * overwrites newer state.
 * Links, tasks and business transitions (phase 1b) run in `afterProjection`.
 */

type Trx=Transaction<DB>;
/** Attempts after which an event stays failed (visible in admin diagnostics). */
export const HOSPEDA_MAX_ATTEMPTS=10;
/** Key of the processor's transaction-level advisory lock. */
const PROCESSOR_LOCK_KEY=113_000_001;
/** Takes the processor lock for the rest of the transaction (the processor and the admin reprocess / skip actions). */
export const lockHospedaProcessor=async(trx:Trx):Promise<void>=>{await sql`SELECT pg_advisory_xact_lock(${PROCESSOR_LOCK_KEY}::bigint)`.execute(trx);};

/** Minutes to wait before retry number `attempts` (1, 2, 4 … capped at 60). */
export const retryDelayMinutes=({attempts}:{attempts:number}):number=>Math.min(2**Math.max(attempts-1,0),60);

/** A stored event as the processor reads it. */
export type StoredHospedaEvent={eventId:string;seq:string;type:string;version:number;occurredAt:Date;historical:boolean;subjectUserId:string|null;subjectVertical:string|null;data:unknown;attempts:number};

/** Context handed to each projection and to the phase 1b hook. */
export type ProjectionContext={trx:Trx;row:StoredHospedaEvent};

/**
 * Phase 1b hook, called after the projections of every known event (historical ones included, since link suggestions also cover the
 * backlog): link suggestions and, for live events only, the automatic business transitions and tasks (`hospedaLinking.ts`). Then the
 * phase 2a earnings reconciliation of payment events (live and historical: earnings are bookkeeping, not a business side effect).
 * Returns a readable note of what it skipped (stored in `process_note` of the processed event).
 */
export async function afterProjection({trx,row,event}:ProjectionContext&{event:HospedaEvent}):Promise<string|null> {
 const note=await hospedaLinkHook({trx,row,event});
 await reconcileAfterHospedaEvent(trx,{type:event.type,subjectUserId:row.subjectUserId,subjectVertical:row.subjectVertical});
 return note;
}

const isVertical=(value:string|null):value is HospedaVertical=>value!==null&&(hospedaVerticals as readonly string[]).includes(value);

/** The client (user + vertical) of a trial/subscription/payment event: both come from the envelope subject. */
function clientOf(row:StoredHospedaEvent):{userId:string;vertical:HospedaVertical} {
 if(!row.subjectUserId||!isVertical(row.subjectVertical))throw new Error(`${row.type}: el sujeto necesita userId y una vertical conocida`);
 return {userId:row.subjectUserId,vertical:row.subjectVertical};
}

const planColumns=(plan:PlanRef)=>({planId:plan.planId,planSlug:plan.planSlug,planName:plan.planName,planVersionId:plan.planVersionId,billingCycle:plan.billingCycle,
 cycleMonths:plan.cycleMonths,listAmountMinor:plan.listAmountMinor,monthlyListAmountMinor:plan.monthlyListAmountMinor,currency:plan.currency});

type ClientGuard='trialOccurredAt'|'subscriptionOccurredAt'|'planOccurredAt';
const guardColumn:Readonly<Record<ClientGuard,string>>={trialOccurredAt:'trial_occurred_at',subscriptionOccurredAt:'subscription_occurred_at',planOccurredAt:'plan_occurred_at'};
type ClientValues=Omit<Updateable<HospedaClients>,'userId'|'vertical'|ClientGuard|'createdAt'|'updatedAt'>;

/** Creates or updates one group of client columns, unless that group was already written by a newer event (`guard`). */
/** Statuses of a successor that is still on its way to replace the current subscription. */
const LIVE_SUCCESSOR_STATUSES=['PENDING_AUTHORIZATION','ACTIVE'] as const;

async function upsertClient(trx:Trx,{userId,vertical,values,guard,occurredAt}:{userId:string;vertical:string;values:ClientValues;guard:ClientGuard;occurredAt:Date}):Promise<void> {
 const stamped={...values,[guard]:occurredAt};
 await trx.insertInto('hospedaClients').values({userId,vertical,...stamped}).onConflict(oc=>oc.columns(['userId','vertical'])
  .doUpdateSet({...stamped,updatedAt:sql`now()`})
  .where(sql<boolean>`hospeda_clients.${sql.raw(guardColumn[guard])} IS NULL OR hospeda_clients.${sql.raw(guardColumn[guard])}<=${occurredAt}`)).execute();
}

/** Plan columns of a takeover whose chain carries no readable plan: never keep the previous chain's plan beside the new chain id. */
const NO_PLAN={planId:null,planSlug:null,planName:null,planVersionId:null,billingCycle:null,cycleMonths:null,listAmountMinor:null,monthlyListAmountMinor:null,currency:null} as const;

/** Statuses that show a subscription was authorized (or already running): the chain behind it is a real one, not an attempt. */
const AUTHORIZED_STATUSES=['ACTIVE','GRACE_PERIOD','PAUSED','SUSPENDED','CANCEL_SCHEDULED'] as const;

/**
 * A chain is "engaged" when it is not just an attempt: it has a non-released PRINCIPAL period payment (it charged), or one of its
 * subscriptions was ever authorized (status ACTIVE, GRACE_PERIOD, PAUSED, SUSPENDED or CANCEL_SCHEDULED, in its creation or a status change).
 * A `subscription.plan_changed` of the chain also engages it (a succession only happens on an authorized subscription). A status change counts only
 * when the chain has a PRINCIPAL creation (a complement chain never engages a client). A chain that only ever was PENDING_AUTHORIZATION, ABANDONED or
 * CHARGE_DECLINED is not engaged. Cancelling later does not undo it. A refund does not undo "charged" either (the chain did charge), so
 * `payment.refunded` does not re-evaluate the card. A chain engaged only by a credit that was then released stops being engaged, and it is
 * re-evaluated on the next event of any chain of the client (each of those runs `considerChain` or the re-election); `payment.released` itself does
 * not trigger it. It reads every stored event (not only the earlier ones), so the answer does not depend on the arrival order.
 */
async function chainEngaged(trx:Trx,{userId,vertical,chainId}:{userId:string;vertical:string;chainId:string}):Promise<boolean> {
 const authorized=sql.join(AUTHORIZED_STATUSES.map(s=>sql`${s}`));
 const found=(await sql<{one:number}>`SELECT 1 AS one WHERE EXISTS (SELECT 1 FROM hospeda_payments p WHERE p.user_id=${userId} AND p.vertical=${vertical} AND p.chain_id=${chainId}
    AND p.subscription_class='PRINCIPAL' AND p.kind='period' AND p.released_at IS NULL)
  OR EXISTS (SELECT 1 FROM hospeda_events e WHERE e.subject_user_id=${userId} AND e.subject_vertical=${vertical} AND e.data->>'chainId'=${chainId}
    AND ((e.type='subscription.created' AND e.data->>'class'='PRINCIPAL' AND e.data->>'status' IN (${authorized}))
      OR (e.type='subscription.plan_changed')
      OR (e.type='subscription.status_changed' AND e.data->>'to' IN (${authorized}) AND EXISTS (SELECT 1 FROM hospeda_events c WHERE c.subject_user_id=${userId} AND c.subject_vertical=${vertical}
        AND c.type='subscription.created' AND c.data->>'class'='PRINCIPAL' AND c.data->>'chainId'=${chainId}))))`.execute(trx)).rows[0];
 return !!found;
}

/** When the chain started: the earliest PRINCIPAL `subscription.created` of the chain (null when none was received yet). */
async function chainStartedAt(trx:Trx,{userId,vertical,chainId}:{userId:string;vertical:string;chainId:string}):Promise<Date|null> {
 const row=(await sql<{startedAt:Date|null}>`SELECT min(occurred_at) AS started_at FROM hospeda_events WHERE subject_user_id=${userId} AND subject_vertical=${vertical}
   AND type='subscription.created' AND data->>'class'='PRINCIPAL' AND data->>'chainId'=${chainId}`.execute(trx)).rows[0];
 return row?.startedAt??null;
}

/**
 * Issue #452. The client row holds ONE chain per (user, vertical), and it shows the latest chain that charged. This is called when an event of a
 * chain other than the row's arrives (creation, status change, payment, plan change). The chain takes the row only when it is engaged (see
 * `chainEngaged`) and, if the row's chain is engaged too, only when it started later. A chain that is just an attempt never gets here. The row
 * is replaced by the chain's current subscription (the root, or the target of its last plan_changed) with the status of its latest event by
 * `occurred_at`, so the arrival order does not matter. Returns true when it took the row.
 */
async function considerChain(trx:Trx,{userId,vertical,chainId,beforeSeq}:{userId:string;vertical:string;chainId:string;beforeSeq:string}):Promise<boolean> {
 const row=await trx.selectFrom('hospedaClients').select('chainId').where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
 if(!row?.chainId||row.chainId===chainId)return false;
 if(!await chainEngaged(trx,{userId,vertical,chainId}))return false;
 if(await chainEngaged(trx,{userId,vertical,chainId:row.chainId})){
  const [candidate,current]=[await chainStartedAt(trx,{userId,vertical,chainId}),await chainStartedAt(trx,{userId,vertical,chainId:row.chainId})];
  // The row's chain start is unknown (a plan_changed made the row before the creation arrived): we cannot tell which chain is newer, so the row stays.
  if(!candidate||!current||candidate<=current)return false;
 }
 const changed=(await sql<{subscriptionId:string;to:unknown;occurredAt:Date}>`SELECT data->>'toSubscriptionId' AS subscription_id,data->'to' AS "to",occurred_at FROM hospeda_events
   WHERE subject_user_id=${userId} AND subject_vertical=${vertical} AND type='subscription.plan_changed' AND data->>'chainId'=${chainId} ORDER BY occurred_at DESC,seq DESC LIMIT 1`.execute(trx)).rows[0];
 const root=changed?undefined:(await sql<{subscriptionId:string}>`SELECT data->>'subscriptionId' AS subscription_id FROM hospeda_events WHERE subject_user_id=${userId} AND subject_vertical=${vertical}
   AND type='subscription.created' AND data->>'class'='PRINCIPAL' AND data->>'chainId'=${chainId} ORDER BY occurred_at ASC,seq ASC LIMIT 1`.execute(trx)).rows[0];
 const subscriptionId=changed?.subscriptionId??root?.subscriptionId;
 if(!subscriptionId)return false;// The creation has not arrived yet: it will come back here.
 const created=(await sql<{data:Record<string,unknown>;occurredAt:Date}>`SELECT data,occurred_at FROM hospeda_events WHERE subject_user_id=${userId} AND subject_vertical=${vertical}
   AND type='subscription.created' AND data->>'subscriptionId'=${subscriptionId} AND data->>'chainId'=${chainId} ORDER BY occurred_at DESC,seq DESC LIMIT 1`.execute(trx)).rows[0];
 const last=(await sql<{type:string;data:Record<string,unknown>;occurredAt:Date}>`SELECT type,data,occurred_at FROM hospeda_events WHERE subject_user_id=${userId} AND subject_vertical=${vertical}
   AND type IN ('subscription.created','subscription.status_changed') AND data->>'subscriptionId'=${subscriptionId} AND data->>'chainId'=${chainId}
   ORDER BY occurred_at DESC,seq DESC LIMIT 1`.execute(trx)).rows[0];
 const text=(v:unknown)=>typeof v==='string'?v:null;
 const status=last?text(last.type==='subscription.created'?last.data.status:last.data.to):null;
 if(!created||!last||!status)return false;
 // The subscription died while its successor is alive (the plan_changed that adopts the successor has not arrived): same hold as `status_changed`.
 if(SUBSCRIPTION_LOST_STATUSES.includes(status)&&await hasLiveSuccessor(trx,{userId,chainId,subscriptionId,beforeSeq}))return false;
 const plan=planRefSchema.safeParse(changed?changed.to:created.data.plan);
 const moved=last.type==='subscription.status_changed';
 const serviceEndsAt=moved?text(last.data.serviceEndsAt):null;
 await trx.updateTable('hospedaClients').set({chainId,subscriptionId,subscriptionStatus:status,paymentMethod:text(created.data.paymentMethod),cancellationReason:moved?text(last.data.cancellationReason):null,
   serviceEndsAt:serviceEndsAt?new Date(serviceEndsAt):null,subscriptionOccurredAt:last.occurredAt,...(plan.success?planColumns(plan.data):NO_PLAN),planOccurredAt:changed?changed.occurredAt:created.occurredAt,
   updatedAt:sql`now()`}).where('userId','=',userId).where('vertical','=',vertical).execute();
 return true;
}

/**
 * Re-election: when the creation of the row's own chain arrives, its start becomes known, so the other engaged chains of the client that were
 * refused earlier for lack of it (see `considerChain`) are evaluated again. Returns true when one of them took the row.
 */
async function reelectChain(trx:Trx,{userId,vertical,beforeSeq}:{userId:string;vertical:string;beforeSeq:string}):Promise<boolean> {
 const others=(await sql<{chainId:string}>`SELECT data->>'chainId' AS chain_id FROM hospeda_events WHERE subject_user_id=${userId} AND subject_vertical=${vertical}
   AND type='subscription.created' AND data->>'class'='PRINCIPAL' GROUP BY 1 ORDER BY min(occurred_at) DESC`.execute(trx)).rows;
 for(const {chainId} of others)if(await considerChain(trx,{userId,vertical,chainId,beforeSeq}))return true;
 return false;
}

/**
 * Copies a successor's last known state (its `subscription.created` or latest `subscription.status_changed` before `beforeSeq`, by seq) onto
 * the client when a `plan_changed` makes it current. Its status events arrived while it was not current, so they only live in the event log.
 * No known state (or no readable status) → the status stays as it was. The payment method comes from the successor's `subscription.created`.
 */
/**
 * True when the chain has a successor of `subscriptionId` that is still alive: a PRINCIPAL subscription created after it (by seq) and before
 * `beforeSeq`, whose last known status is PENDING_AUTHORIZATION or ACTIVE. An allowlist on purpose: an unknown status never holds a loss.
 * Hospeda closes the succession (plan_changed) in the same transaction as the old subscription's end, so a hold is never left open.
 */
async function hasLiveSuccessor(trx:Trx,{userId,chainId,subscriptionId,beforeSeq}:{userId:string;chainId:string;subscriptionId:string;beforeSeq:string}):Promise<boolean> {
 const live=sql.join(LIVE_SUCCESSOR_STATUSES.map(s=>sql`${s}`));
 const row=(await sql<{one:number}>`SELECT 1 AS one FROM hospeda_events c WHERE c.subject_user_id=${userId} AND c.type='subscription.created' AND c.data->>'class'='PRINCIPAL'
   AND c.data->>'chainId'=${chainId} AND c.data->>'subscriptionId'<>${subscriptionId} AND c.seq<${beforeSeq}::bigint
   AND c.seq>coalesce((SELECT max(o.seq) FROM hospeda_events o WHERE o.subject_user_id=${userId} AND o.type='subscription.created' AND o.data->>'subscriptionId'=${subscriptionId}
     AND o.data->>'chainId'=${chainId} AND o.seq<${beforeSeq}::bigint),0)
   AND coalesce((SELECT s.data->>'to' FROM hospeda_events s WHERE s.subject_user_id=${userId} AND s.type='subscription.status_changed' AND s.seq<${beforeSeq}::bigint
     AND s.data->>'subscriptionId'=c.data->>'subscriptionId' AND s.data->>'chainId'=${chainId} ORDER BY s.seq DESC LIMIT 1),c.data->>'status') IN (${live}) LIMIT 1`.execute(trx)).rows[0];
 return !!row;
}

async function adoptSubscriptionState(trx:Trx,{userId,vertical,chainId,subscriptionId,beforeSeq}:{userId:string;vertical:string;chainId:string;subscriptionId:string;beforeSeq:string|number}):Promise<void> {
 const last=(await sql<{type:string;data:Record<string,unknown>;occurredAt:Date}>`SELECT type,data,occurred_at FROM hospeda_events
   WHERE subject_user_id=${userId} AND type IN ('subscription.created','subscription.status_changed') AND data->>'subscriptionId'=${subscriptionId}
     AND data->>'chainId'=${chainId} AND seq<${String(beforeSeq)}::bigint ORDER BY seq DESC LIMIT 1`.execute(trx)).rows[0];
 const created=last?.type==='subscription.created',text=(v:unknown)=>typeof v==='string'?v:null,status=last?text(created?last.data.status:last.data.to):null;
 if(!last||!status)return;
 const origin=created?last:(await sql<{data:Record<string,unknown>}>`SELECT data FROM hospeda_events WHERE subject_user_id=${userId} AND type='subscription.created'
   AND data->>'subscriptionId'=${subscriptionId} AND data->>'chainId'=${chainId} AND seq<${String(beforeSeq)}::bigint ORDER BY seq DESC LIMIT 1`.execute(trx)).rows[0];
 const paymentMethod=text(origin?.data.paymentMethod);
 await sql`UPDATE hospeda_clients SET subscription_status=${status},payment_method=coalesce(${paymentMethod},payment_method),cancellation_reason=${created?null:text(last.data.cancellationReason)},
   service_ends_at=${created?null:text(last.data.serviceEndsAt)}::timestamptz,subscription_occurred_at=${last.occurredAt},updated_at=now()
   WHERE user_id=${userId} AND vertical=${vertical} AND chain_id=${chainId} AND subscription_id=${subscriptionId}`.execute(trx);
}

/** first_payment_at = earliest non-released PRINCIPAL period credit (recomputed, so order and releases never leave it stale). */
async function refreshFirstPayment(trx:Trx,{userId,vertical}:{userId:string;vertical:string}):Promise<void> {
 await trx.insertInto('hospedaClients').values({userId,vertical}).onConflict(oc=>oc.columns(['userId','vertical']).doNothing()).execute();
 await sql`UPDATE hospeda_clients c SET first_payment_at=(SELECT min(p.credited_at) FROM hospeda_payments p WHERE p.user_id=c.user_id AND p.vertical=c.vertical
   AND p.subscription_class='PRINCIPAL' AND p.kind='period' AND p.released_at IS NULL),updated_at=now() WHERE c.user_id=${userId} AND c.vertical=${vertical}`.execute(trx);
}

const isClosedUser=async(trx:Trx,userId:string|null):Promise<boolean>=>!!userId&&!!(await trx.selectFrom('hospedaUsers').select('closed').where('userId','=',userId).executeTakeFirst())?.closed;
/**
 * Rewrites the stored data of the given events with `pseudonymiseEventData` (personal events keep ids, dates and statuses; free-text
 * fields are removed). Personal data of a closed account is never stored again.
 */
async function pseudonymiseEvents(trx:Trx,rows:readonly {eventId:string;type:string;version:number;data:unknown}[]):Promise<void> {
 for(const row of rows){
  const data=pseudonymiseEventData({type:row.type,version:row.version,data:row.data&&typeof row.data==='object'?row.data as Record<string,unknown>:{}});
  await sql`UPDATE hospeda_events SET data=${JSON.stringify(data)}::text::jsonb WHERE event_id=${row.eventId}`.execute(trx);
 }
}
const pseudonymiseOwnEvent=(trx:Trx,row:StoredHospedaEvent)=>pseudonymiseEvents(trx,[row]);

/** Applies one known event to the projections. May return a readable note of what it did not apply (stored in `process_note`). */
async function project({trx,row}:ProjectionContext,event:HospedaEvent):Promise<string|void> {
 const occurredAt=row.occurredAt,nextSeq=String(BigInt(row.seq)+1n);// Events up to and including this one.
 switch(event.type){
  case 'user.created':case 'user.updated':{
   const d=event.data;
   if(await isClosedUser(trx,d.userId)){await pseudonymiseOwnEvent(trx,row);return;}
   const values={email:d.email,displayName:d.displayName,firstName:d.firstName,lastName:d.lastName,mobilePhone:d.phones.mobile,whatsapp:d.phones.whatsapp,
    workPhone:d.phones.work,homePhone:d.phones.home,city:d.city,region:d.region,hospedaCreatedAt:d.createdAt,sourceOccurredAt:occurredAt};
   await trx.insertInto('hospedaUsers').values({userId:d.userId,...values}).onConflict(oc=>oc.column('userId').doUpdateSet({...values,updatedAt:sql`now()`})
    .where('hospedaUsers.sourceOccurredAt','<=',occurredAt).where('hospedaUsers.closed','=',false)).execute();
   return;
  }
  case 'listing.created':case 'listing.updated':case 'listing.status_changed':{
   const d=event.data;
   if(await isClosedUser(trx,d.ownerUserId)){
    // Closed account: only the non-personal columns (vertical, owner, status) still follow the events.
    const values={vertical:d.vertical,ownerUserId:d.ownerUserId,status:d.status,previousStatus:d.previousStatus,sourceOccurredAt:occurredAt};
    await trx.insertInto('hospedaListings').values({listingId:d.listingId,...values}).onConflict(oc=>oc.column('listingId').doUpdateSet({...values,updatedAt:sql`now()`})
     .where('hospedaListings.sourceOccurredAt','<=',occurredAt)).execute();
    await pseudonymiseOwnEvent(trx,row);
    return;
   }
   const values={vertical:d.vertical,ownerUserId:d.ownerUserId,name:d.name,slug:d.slug,publicUrl:d.publicUrl,city:d.city,destinationName:d.destinationName,
    email:d.email,phone:d.phone,whatsapp:d.whatsapp,status:d.status,previousStatus:d.previousStatus,sourceOccurredAt:occurredAt};
   await trx.insertInto('hospedaListings').values({listingId:d.listingId,...values}).onConflict(oc=>oc.column('listingId').doUpdateSet({...values,updatedAt:sql`now()`})
    .where('hospedaListings.sourceOccurredAt','<=',occurredAt)).execute();
   return;
  }
  case 'trial.started':
   await upsertClient(trx,{...clientOf(row),guard:'trialOccurredAt',occurredAt,values:{trialId:event.data.trialId,trialStatus:'active',trialStartedAt:event.data.startedAt,trialEndsAt:event.data.endsAt,trialEndedAt:null}});
   return;
  case 'trial.extended':
   await upsertClient(trx,{...clientOf(row),guard:'trialOccurredAt',occurredAt,values:{trialId:event.data.trialId,trialStatus:'active',trialEndsAt:event.data.endsAt,trialEndedAt:null}});
   return;
  case 'trial.ended':
   await upsertClient(trx,{...clientOf(row),guard:'trialOccurredAt',occurredAt,values:{trialId:event.data.trialId,trialStatus:event.data.outcome,trialEndedAt:event.data.endedAt}});
   return;
  case 'subscription.created':{
   const d=event.data;
   if(d.class!=='PRINCIPAL')return;// Complements are decided in phase 2 («¿Lo provocó el vendedor?»); the event stays stored.
   const client=clientOf(row);
   // A successor (same chain, another subscription already current) is never current when created: it becomes current only through the
   // `subscription.plan_changed` that points at it. Until then the old subscription keeps the client's status, plan and id.
   const onCard=await trx.selectFrom('hospedaClients').select('chainId').where('userId','=',client.userId).where('vertical','=',client.vertical).executeTakeFirst();
   if(onCard?.chainId&&onCard.chainId!==d.chainId){
    // Issue #452: another chain is on the card. This one takes it only if it is already authorized or charged; an attempt (pending, abandoned,
    // declined) never replaces a chain that charged, and replaces one that never charged as before.
    if(await considerChain(trx,{...client,chainId:d.chainId,beforeSeq:nextSeq}))return;
    if(await chainEngaged(trx,{...client,chainId:onCard.chainId}))return;
   }
   // The creation of the row's own chain makes its start known: a newer engaged chain refused for lack of it gets another chance.
   if(onCard?.chainId===d.chainId&&await reelectChain(trx,{...client,beforeSeq:nextSeq}))return;
   const current=await trx.selectFrom('hospedaClients').select(['subscriptionId']).where('userId','=',client.userId).where('vertical','=',client.vertical)
    .where('chainId','=',d.chainId).executeTakeFirst();
   if(current?.subscriptionId&&current.subscriptionId!==d.subscriptionId)return;
   await upsertClient(trx,{...client,guard:'subscriptionOccurredAt',occurredAt,values:{subscriptionId:d.subscriptionId,chainId:d.chainId,subscriptionStatus:d.status,paymentMethod:d.paymentMethod,cancellationReason:null,serviceEndsAt:null}});
   if(d.plan)await upsertClient(trx,{...client,guard:'planOccurredAt',occurredAt,values:planColumns(d.plan)});
   return;
  }
  case 'subscription.status_changed':{
   // Only the client's current subscription of its PRINCIPAL chain: a complement chain, a pending / abandoned / declined successor or the
   // old subscription after a succession never touch the client's status (Hospeda: the current one is the root, or the
   // `toSubscriptionId` of the last `plan_changed` by seq). The state of a successor is read back from its events when it becomes current.
   const d=event.data,{userId,vertical}=clientOf(row),closed=await isClosedUser(trx,userId);
   if(closed)await pseudonymiseOwnEvent(trx,row);// The cancellation reason is free text.
   const onCard=await trx.selectFrom('hospedaClients').select('chainId').where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
   if(onCard?.chainId&&onCard.chainId!==d.chainId){await considerChain(trx,{userId,vertical,chainId:d.chainId,beforeSeq:nextSeq});return;}// Issue #452: a chain that just got authorized may take the card.
   // The old subscription ends while its successor is alive (normal succession: successor ACTIVE → old CANCELLED → plan_changed, or the old
   // one dying first): the client is not lost, so its status is held until the plan_changed adopts the successor. Otherwise the live
   // transitions would read a transient CANCELLED and move an unpaid business back.
   if(SUBSCRIPTION_LOST_STATUSES.includes(d.to)&&await hasLiveSuccessor(trx,{userId,chainId:d.chainId,subscriptionId:d.subscriptionId,beforeSeq:row.seq}))return;
   await sql`UPDATE hospeda_clients SET subscription_status=${d.to},cancellation_reason=${closed?null:d.cancellationReason},service_ends_at=${d.serviceEndsAt},
     subscription_occurred_at=${occurredAt},updated_at=now()
     WHERE user_id=${userId} AND vertical=${vertical} AND chain_id=${d.chainId} AND subscription_id=${d.subscriptionId}
       AND (subscription_occurred_at IS NULL OR subscription_occurred_at<=${occurredAt})`.execute(trx);
   return;
  }
  case 'subscription.plan_changed':{
   const d=event.data,{userId,vertical}=clientOf(row);
   const before=await trx.selectFrom('hospedaClients').select(['subscriptionId','chainId']).where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
   const values={...planColumns(d.to),subscriptionId:d.toSubscriptionId,planOccurredAt:occurredAt};
   let moved=0;
   if(!before){
    // The plan_changed got here before the creation of its chain (unordered push, or the root backfilled later with a higher seq). It still
    // makes the successor current: the late creations of the chain then find a current subscription and leave it alone.
    moved=Number((await trx.insertInto('hospedaClients').values({userId,vertical,chainId:d.chainId,...values,subscriptionOccurredAt:null}).onConflict(oc=>oc.columns(['userId','vertical']).doNothing()).executeTakeFirst()).numInsertedOrUpdatedRows??0);
   }else if(before.chainId==null||before.chainId===d.chainId){
    // A row with no chain (made by a trial or a payment) is unclaimed: this chain takes it. A row of another chain is never touched.
    const updated=await trx.updateTable('hospedaClients').set({...values,chainId:d.chainId,updatedAt:sql`now()`}).where('userId','=',userId).where('vertical','=',vertical)
     .where(eb=>eb.or([eb('chainId','is',null),eb('chainId','=',d.chainId)]))
     .where(eb=>eb.or([eb('planOccurredAt','is',null),eb('planOccurredAt','<=',occurredAt)])).executeTakeFirst();
    moved=Number(updated.numUpdatedRows);
   }else if(await considerChain(trx,{userId,vertical,chainId:d.chainId,beforeSeq:nextSeq}))return;// Issue #452: the successor of another chain, already authorized, may take the card.

   // A succession makes the successor current: the client takes its last known state (it may still be PENDING_AUTHORIZATION when the old
   // subscription died first). A same-subscription change (deferred downgrade, migration) keeps the status as it is.
   if(moved>0&&before?.subscriptionId!==d.toSubscriptionId)await adoptSubscriptionState(trx,{userId,vertical,chainId:d.chainId,subscriptionId:d.toSubscriptionId,beforeSeq:row.seq});
   return;
  }
  case 'payment.credited':{
   const d=event.data,client=clientOf(row);
   const inserted=await trx.insertInto('hospedaPayments').values({creditId:d.creditId,...client,paymentId:d.paymentId,manualPaymentId:d.manualPaymentId,source:d.source,subscriptionId:d.subscriptionId,
    chainId:d.chainId,subscriptionClass:d.subscriptionClass,sequence:d.sequence,kind:d.kind,periodStart:d.periodStart,periodEnd:d.periodEnd,creditedAt:d.creditedAt,
    ...(d.plan?planColumns(d.plan):{}),addonInstanceId:d.addonInstanceId,chargedAmountMinor:d.chargedAmountMinor,currency:d.currency,historical:row.historical})
    .onConflict(oc=>oc.column('creditId').doNothing()).returning('creditId').executeTakeFirst();
   // Events of this subject that waited for the credit (a backfilled one arrives after them) get fresh attempts, even if they gave up.
   if(inserted)await sql`UPDATE hospeda_events SET attempts=0,next_attempt_at=NULL WHERE processed_at IS NULL AND data->>'creditId'=${d.creditId}
     AND type IN ('payment.released','payment.refunded','payment.chargeback_reversed')
     AND subject_user_id IS NOT DISTINCT FROM ${row.subjectUserId} AND subject_vertical IS NOT DISTINCT FROM ${row.subjectVertical}`.execute(trx);
   await refreshFirstPayment(trx,client);
   if(d.subscriptionClass==='PRINCIPAL'&&d.chainId)await considerChain(trx,{...client,chainId:d.chainId,beforeSeq:nextSeq});// Issue #452: a chain that charged may take the card.
   return;
  }
  case 'payment.released':{
   const d=event.data,client=clientOf(row);
   const found=await trx.selectFrom('hospedaPayments').select('creditId').where('creditId','=',d.creditId).executeTakeFirst();
   // The credit has a lower seq of the same subject: when it is missing it was not received yet (pull recovers it), so retry.
   if(!found)throw new Error('payment.released de un crédito que todavía no llegó');
   await trx.updateTable('hospedaPayments').set({releasedAt:d.releasedAt,releaseReason:d.reason,updatedAt:sql`now()`}).where('creditId','=',d.creditId).where('releasedAt','is',null).execute();
   await refreshFirstPayment(trx,client);
   return;
  }
  case 'payment.refunded':{
   const d=event.data;
   if(!d.creditId)return;// Without a credit there is nothing to attach it to; phase 2 decisions read the stored event.
   const found=await trx.selectFrom('hospedaPayments').select('creditId').where('creditId','=',d.creditId).executeTakeFirst();
   if(!found)throw new Error('payment.refunded de un crédito que todavía no llegó');
   await sql`UPDATE hospeda_payments SET refunded_amount_minor=refunded_amount_minor+${d.amountMinor},refund_event_ids=array_append(refund_event_ids,${row.eventId}::uuid),updated_at=now()
     WHERE credit_id=${d.creditId} AND NOT (${row.eventId}::uuid=ANY(refund_event_ids))`.execute(trx);
   // P15: a reversal that gave up waiting for this chargeback (pull brought it late) gets a fresh set of attempts.
   if(d.kind==='chargeback')await sql`UPDATE hospeda_events SET attempts=0,next_attempt_at=NULL WHERE type='payment.chargeback_reversed' AND processed_at IS NULL
     AND subject_user_id IS NOT DISTINCT FROM ${row.subjectUserId} AND subject_vertical IS NOT DISTINCT FROM ${row.subjectVertical}`.execute(trx);
   return;
  }
  case 'payment.chargeback_reversed':{
   // P15: recorded against the chargeback it reverses; earnings then ignore that refund (the reconciler undoes a discount). Only a true gap
   // (credit or chargeback not received yet) retries; a duplicate or a mismatch finishes with a note, so it never blocks its subject.
   const d=event.data;
   if(!d.creditId)return 'Contracargo revertido sin período acreditado: no hay comisión que corregir.';
   const done=await trx.selectFrom('hospedaChargebackReversals').select('refundEventId').where('reversalEventId','=',row.eventId).executeTakeFirst();
   if(done)return;// Reprocessing.
   const found=await trx.selectFrom('hospedaPayments').select('creditId').where('creditId','=',d.creditId).executeTakeFirst();
   if(!found)throw new Error('payment.chargeback_reversed: falta el crédito, todavía no llegó');
   const chargebacks=(await sql<{eventId:string;data:Record<string,unknown>;reversed:boolean}>`SELECT e.event_id::text AS event_id,e.data,
     EXISTS(SELECT 1 FROM hospeda_chargeback_reversals r WHERE r.refund_event_id=e.event_id) AS reversed
     FROM hospeda_payments p JOIN hospeda_events e ON e.event_id=ANY(p.refund_event_ids)
     WHERE p.credit_id=${d.creditId} AND e.type='payment.refunded' AND e.data->>'kind'='chargeback' ORDER BY e.seq`.execute(trx)).rows;
   // The chargeback has a lower seq of the same subject: when it is missing it was not received yet (pull recovers it), so retry.
   if(!chargebacks.length)throw new Error('payment.chargeback_reversed: falta el contracargo de ese crédito, todavía no llegó');
   const mismatches=reversalMismatches(d);
   const match=chargebacks.find(c=>!c.reversed&&!mismatches(c.data).length);
   if(!match){
    if(chargebacks.some(c=>c.reversed&&!mismatches(c.data).length)||chargebacks.every(c=>c.reversed))return 'Reversión repetida: el contracargo de ese crédito ya estaba revertido; no se aplicó de nuevo.';
    return `Reversión sin aplicar: no coincide con el contracargo del crédito (${mismatches(chargebacks.find(c=>!c.reversed)!.data).join(', ')}).`;
   }
   const inserted=await trx.insertInto('hospedaChargebackReversals').values({refundEventId:match.eventId,reversalEventId:row.eventId,creditId:d.creditId,reversedAt:d.reversedAt})
    .onConflict(oc=>oc.doNothing()).returning('refundEventId').executeTakeFirst();
   // The money came back: the credit no longer counts it as refunded (once, with the reversal row).
   if(inserted)await sql`UPDATE hospeda_payments SET refunded_amount_minor=GREATEST(refunded_amount_minor-${d.amountMinor},0),updated_at=now() WHERE credit_id=${d.creditId}`.execute(trx);
   return;
  }
  case 'account.closed':{
   const userId=event.data.userId;
   await trx.insertInto('hospedaUsers').values({userId,closed:true,closedAt:occurredAt,sourceOccurredAt:occurredAt}).onConflict(oc=>oc.column('userId').doUpdateSet({
    email:null,displayName:null,firstName:null,lastName:null,mobilePhone:null,whatsapp:null,workPhone:null,homePhone:null,city:null,region:null,
    closed:true,closedAt:sql`coalesce(hospeda_users.closed_at,${occurredAt})`,updatedAt:sql`now()`})).execute();
   await trx.updateTable('hospedaListings').set({name:null,slug:null,publicUrl:null,city:null,destinationName:null,email:null,phone:null,whatsapp:null,updatedAt:sql`now()`})
    .where('ownerUserId','=',userId).execute();
   await trx.updateTable('hospedaLinks').set({candidates:sql`'[]'::jsonb`,updatedAt:sql`now()`}).where('userId','=',userId).execute();
   await trx.updateTable('hospedaClients').set({cancellationReason:null,updatedAt:sql`now()`}).where('userId','=',userId).execute();
   // Pending ones included: they keep ids and statuses, so they still process (and never fail on the removed fields).
   const own=await sql<{eventId:string;type:string;version:number;data:unknown}>`SELECT event_id,type,version,data FROM hospeda_events
     WHERE (type IN (${personalTypes()}) AND (subject_user_id=${userId} OR data->>'userId'=${userId} OR data->>'ownerUserId'=${userId}))
      OR (type='subscription.status_changed' AND subject_user_id=${userId})`.execute(trx);
   await pseudonymiseEvents(trx,own.rows);
   return;
  }
  case 'catalog.changed':
   // Phase 2b: a live change asks for one catalog read after the processor run (historical ones are old news).
   if(!row.historical)requestHospedaCatalogRefresh();
   return;
 }
}

type ReversalData=Extract<HospedaEvent,{type:'payment.chargeback_reversed'}>['data'];
/** Fields of a stored chargeback (`payment.refunded` data) that disagree with a reversal; empty when it is the chargeback it reverses. */
const reversalMismatches=(d:ReversalData)=>(c:Record<string,unknown>):string[]=>{
 const differs=(field:'paymentId'|'manualPaymentId')=>d[field]!==null&&c[field]!=null&&c[field]!==d[field];
 return [c.chainId!==d.chainId?'cadena':null,c.sequence!==d.sequence?'secuencia':null,differs('paymentId')?'pago':null,differs('manualPaymentId')?'pago manual':null,
  c.amountMinor!==d.amountMinor?'monto':null,d.currency!=='ARS'||c.currency!=='ARS'?'moneda':null].filter((x):x is string=>!!x);
};

const personalTypes=()=>sql.join(HOSPEDA_PERSONAL_DATA_TYPES.map(type=>sql`${type}`));
const isPersonalType=(type:string)=>(HOSPEDA_PERSONAL_DATA_TYPES as readonly string[]).includes(type);
/** Owner of a personal event of unknown version: subject, else `userId` / `ownerUserId` of its data. */
function personalOwner(row:StoredHospedaEvent):string|null {
 const data=row.data&&typeof row.data==='object'?row.data as Record<string,unknown>:{};
 const fromData=typeof data.userId==='string'?data.userId:typeof data.ownerUserId==='string'?data.ownerUserId:null;
 return row.subjectUserId??fromData;
}

/**
 * Projects one stored event and runs the phase 1b hook. Unknown types or versions are a no-op (a personal one of a closed account is
 * pseudonymised). Pseudonymised data that no longer parses is a no-op too, so it never blocks its subject.
 */
export async function applyHospedaEvent(context:ProjectionContext):Promise<string|null> {
 const {row}=context;
 let parsed:ReturnType<typeof parseHospedaEventData>;
 try{parsed=parseHospedaEventData({type:row.type,version:row.version,data:row.data});}
 catch(error){if(isPseudonymisedData(row.data))return null;throw error;}
 if(!parsed.known){
  if(isPersonalType(row.type)&&!isPseudonymisedData(row.data)&&await isClosedUser(context.trx,personalOwner(row)))await pseudonymiseOwnEvent(context.trx,row);
  return null;
 }
 const projected=await project(context,parsed.event);
 const hooked=await afterProjection({...context,event:parsed.event});
 return [projected,hooked].filter(Boolean).join(' ')||null;
}

/** Stores one envelope (push or pull); true when it was new. Duplicates (same event id, seq or natural key) are ignored. */
export async function storeHospedaEvent({envelope,via}:{envelope:HospedaEnvelope;via:'push'|'pull'}):Promise<boolean> {
 const inserted=await db.insertInto('hospedaEvents').values({eventId:envelope.id,seq:envelope.seq,type:envelope.type,version:envelope.version,occurredAt:envelope.occurredAt,
  emittedAt:envelope.emittedAt,historical:envelope.historical,naturalKey:envelope.naturalKey,subjectUserId:envelope.subject.userId,subjectVertical:envelope.subject.vertical,
  data:sql`${JSON.stringify(envelope.data)}::text::jsonb`,receivedVia:via}).onConflict(oc=>oc.doNothing()).returning('eventId').executeTakeFirst();
 return !!inserted;
}

/** Error text stored in `process_error`: the message only (Zod lists paths and expectations, not values), truncated. */
const errorText=(error:unknown):string=>(error instanceof Error?error.message:'Error desconocido').slice(0,1000);

/**
 * Next event that may run now: unprocessed, not waiting for a retry, not failed for good, and no earlier unprocessed event of its subject
 * that it must wait for. A live event waits for every earlier one; a historical event only for earlier historical ones and for a live
 * `account.closed` (so backfilled personal data is never projected for a closed account).
 */
async function nextEvent(trx:Trx):Promise<StoredHospedaEvent|undefined> {
 const result=await sql<StoredHospedaEvent>`SELECT e.event_id,e.seq::text AS seq,e.type,e.version,e.occurred_at,e.historical,e.subject_user_id,e.subject_vertical,e.data,e.attempts
  FROM hospeda_events e
  WHERE e.processed_at IS NULL AND e.attempts<${HOSPEDA_MAX_ATTEMPTS} AND (e.next_attempt_at IS NULL OR e.next_attempt_at<=now())
   AND NOT EXISTS(SELECT 1 FROM hospeda_events p WHERE p.subject_user_id=e.subject_user_id AND p.subject_vertical=e.subject_vertical AND p.seq<e.seq AND p.processed_at IS NULL AND (p.historical OR NOT e.historical OR p.type='account.closed'))
   AND (e.subject_vertical IS NOT NULL OR NOT EXISTS(SELECT 1 FROM hospeda_events p WHERE p.subject_user_id=e.subject_user_id AND p.subject_vertical IS NULL AND p.seq<e.seq AND p.processed_at IS NULL AND (p.historical OR NOT e.historical OR p.type='account.closed')))
   AND (e.subject_user_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM hospeda_events p WHERE p.subject_user_id IS NULL AND p.subject_vertical IS NOT DISTINCT FROM e.subject_vertical AND p.seq<e.seq AND p.processed_at IS NULL))
  ORDER BY e.seq LIMIT 1`.execute(trx);
 return result.rows[0];
}

/** Processes every event that may run now. Returns how many were processed and how many failed in this run. */
export async function processHospedaEvents({database=db,maxEvents=5000}:{database?:Kysely<DB>;maxEvents?:number}={}):Promise<{processed:number;failed:number}> {
 let processed=0,failed=0;
 for(let i=0;i<maxEvents;i++){
  const outcome=await database.transaction().execute(async trx=>{
   await lockHospedaProcessor(trx);
   const row=await nextEvent(trx);
   if(!row)return 'empty' as const;
   await sql`SAVEPOINT hospeda_event`.execute(trx);
   let savepointLive=true;
   try{
    const note=await applyHospedaEvent({trx,row});
    await trx.updateTable('hospedaEvents').set({processedAt:sql`now()`,processError:null,processNote:note?.slice(0,1000)??null,nextAttemptAt:null}).where('eventId','=',row.eventId).execute();
    await sql`RELEASE SAVEPOINT hospeda_event`.execute(trx);
    savepointLive=false;
    return 'processed' as const;
   }catch(error){
    if(!savepointLive)throw error;// Released: nothing to roll back to; the whole transaction fails and the event stays pending.
    await sql`ROLLBACK TO SAVEPOINT hospeda_event`.execute(trx);
    const attempts=row.attempts+1;
    await trx.updateTable('hospedaEvents').set({attempts,processError:errorText(error),
     nextAttemptAt:attempts>=HOSPEDA_MAX_ATTEMPTS?null:sql`now()+make_interval(mins=>${retryDelayMinutes({attempts})}::int)`}).where('eventId','=',row.eventId).execute();
    return 'failed' as const;
   }
  });
  if(outcome==='empty')break;
  if(outcome==='processed')processed++;else failed++;
 }
 return {processed,failed};
}

let running:Promise<void>|null=null,again=false;
/**
 * Starts the processor in the background (the webhook does not wait for it). Calls while it runs coalesce into one more pass.
 * Returns the in-flight run so tests and the timer can await it; it never rejects.
 */
export function kickHospedaProcessor():Promise<void> {
 if(running){again=true;return running;}
 running=(async()=>{
  try{
   do{
    again=false;
    try{await processHospedaEvents();}
    catch(error){console.error('[hospeda] processor failed:',error instanceof Error?error.message:'unknown error');}
    // Live `catalog.changed` events of this pass (any number) coalesce into one catalog read, after their transactions committed. A kick
    // that arrives while the read is slow sets `again`, so the loop processes its events too (no kick is dropped).
    await runRequestedCatalogRefresh();
   }while(again);
  }finally{running=null;}
 })();
 return running;
}

let lastEarningsSweepDay:string|null=null;
/**
 * Once per Argentina day (called from the Hospeda timer): the reimputation grace sweep under the processor lock. Never rejects; a failure
 * is retried on the next tick.
 */
export async function runDailyEarningsSweep({now=new Date()}:{now?:Date}={}):Promise<void> {
 const today=localDay(now);
 if(lastEarningsSweepDay===today)return;
 try{
  await db.transaction().execute(async trx=>{await lockHospedaProcessor(trx);await sweepReimputationGrace(trx,{now});});
  lastEarningsSweepDay=today;
 }catch(error){console.error('[hospeda] earnings sweep failed:',error instanceof Error?error.message:'unknown error');}
}
