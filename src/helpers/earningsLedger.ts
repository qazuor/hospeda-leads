import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB} from './schema';
import {hospedaEarningsStartDate} from './hospedaConfig';
import {EARNING_VERTICALS,argentinaMonth,batchQuantityEarnings,clientEarnings,planLedger,reimputeGraceExpired,type BatchQuantityOutput,type ClientEarningsOutput,type DesiredEarning,type EarningConcept,type RealCredit,type RealExtra,type RealRefund,type StoredEarning} from './earningsReal';

/**
 * Spec 113 phase 2a: the reconciler of the earnings ledger (`seller_earnings`). It loads the facts of a client (link, credits, refunds
 * with their decisions, complement / upgrade marks), runs the pure engine (`earningsReal.ts`) and inserts only the difference with what is
 * stored (`planLedger`): new rows or compensating rows, never an update. Callers hold the Hospeda processor lock
 * (`lockHospedaProcessor`), so the processor, link decisions and refund / complement decisions never interleave.
 * Without `HOSPEDA_EARNINGS_START_DATE` nothing is generated nor corrected.
 * Earnings are bookkeeping, not a side effect on the business: they follow historical events too (§Eventos históricos only forbids tasks,
 * notices and status transitions).
 */

type Trx=Transaction<DB>;
type Reader=Trx|Kysely<DB>;
/** A Hospeda client. */
export type ClientRef={userId:string;vertical:string};
/** What the engine needs about a client's link. */
type LinkFacts={id:string;accountId:string|null;status:string;attribution:'seller'|'none'|null;sellerEmail:string|null;commissionBase:'list'|'charged';fichaCompleta:boolean};
/** Every fact of one client. */
export type ClientFacts=ClientRef&{link:LinkFacts|null;credits:RealCredit[];refunds:(RealRefund&{eventId:string})[];extras:RealExtra[]};

const pairKey=({userId,vertical}:ClientRef)=>`${userId}\u0000${vertical}`;
const pairsSql=(pairs:readonly ClientRef[])=>sql.join(pairs.map(p=>sql`(${p.userId}::text,${p.vertical}::text)`));

/** Facts of many clients in four queries. A chargeback Hospeda won (P15) comes with `reversed: true`. */
export async function loadClientFacts(database:Reader,pairs:readonly ClientRef[]):Promise<Map<string,ClientFacts>> {
 const facts=new Map<string,ClientFacts>(pairs.map(p=>[pairKey(p),{userId:p.userId,vertical:p.vertical,link:null,credits:[],refunds:[],extras:[]}]));
 if(!pairs.length)return facts;
 const [links,credits,refunds,marks]=await Promise.all([
  sql<LinkFacts&ClientRef>`SELECT l.id::text AS id,l.user_id,l.vertical,l.account_id::text AS account_id,l.status,l.attribution,l.seller_email,l.commission_base,l.ficha_completa
   FROM hospeda_links l WHERE (l.user_id,l.vertical) IN (${pairsSql(pairs)})`.execute(database),
  sql<ClientRef&{creditId:string;chainId:string;subscriptionId:string;subscriptionClass:'PRINCIPAL'|'COMPLEMENTO';sequence:number;kind:'period'|'proration';creditedAt:Date;cycleMonths:number|null;
   monthlyListAmountMinor:string|null;chargedAmountMinor:string;releaseReason:RealCredit['releaseReason'];releasedAt:Date|null}>`SELECT p.user_id,p.vertical,p.credit_id,p.chain_id,p.subscription_id,p.subscription_class,p.sequence,p.kind,
   p.credited_at,p.cycle_months,p.monthly_list_amount_minor::text AS monthly_list_amount_minor,p.charged_amount_minor::text AS charged_amount_minor,p.release_reason,p.released_at
   FROM hospeda_payments p WHERE (p.user_id,p.vertical) IN (${pairsSql(pairs)})`.execute(database),
  sql<ClientRef&{eventId:string;creditId:string;refundId:string|null;amountMinor:string;executedAt:string;discount:boolean|null;reversed:boolean}>`SELECT p.user_id,p.vertical,e.event_id::text AS event_id,p.credit_id,
   e.data->>'refundId' AS refund_id,e.data->>'amountMinor' AS amount_minor,e.data->>'executedAt' AS executed_at,d.discount,
   EXISTS(SELECT 1 FROM hospeda_chargeback_reversals cr WHERE cr.refund_event_id=e.event_id) AS reversed
   FROM hospeda_payments p JOIN hospeda_events e ON e.event_id=ANY(p.refund_event_ids)
   LEFT JOIN hospeda_links l ON l.user_id=p.user_id AND l.vertical=p.vertical
   LEFT JOIN hospeda_refund_decisions d ON d.link_id=l.id AND d.refund_key=coalesce(e.data->>'refundId',e.event_id::text)
   WHERE (p.user_id,p.vertical) IN (${pairsSql(pairs)})`.execute(database),
  sql<ClientRef&{kind:RealExtra['kind'];subjectKey:string;sellerCaused:boolean}>`SELECT l.user_id,l.vertical,m.kind,m.subject_key,m.seller_caused
   FROM hospeda_link_marks m JOIN hospeda_links l ON l.id=m.link_id WHERE (l.user_id,l.vertical) IN (${pairsSql(pairs)})`.execute(database),
 ]);
 for(const l of links.rows)facts.get(pairKey(l))!.link={id:l.id,accountId:l.accountId,status:l.status,attribution:l.attribution,sellerEmail:l.sellerEmail,commissionBase:l.commissionBase,fichaCompleta:l.fichaCompleta};
 for(const c of credits.rows)facts.get(pairKey(c))?.credits.push({creditId:c.creditId,chainId:c.chainId,subscriptionId:c.subscriptionId,subscriptionClass:c.subscriptionClass,sequence:c.sequence,kind:c.kind,
  creditedAt:c.creditedAt,cycleMonths:c.cycleMonths,monthlyListAmountMinor:c.monthlyListAmountMinor===null?null:Number(c.monthlyListAmountMinor),chargedAmountMinor:Number(c.chargedAmountMinor),
  releaseReason:c.releasedAt?c.releaseReason??'other':null,releasedAt:c.releasedAt});
 for(const r of refunds.rows)facts.get(pairKey(r))?.refunds.push({eventId:r.eventId,refundKey:r.refundId??r.eventId,creditId:r.creditId,amountMinor:Number(r.amountMinor),executedAt:new Date(r.executedAt),discount:r.discount,reversed:r.reversed});
 for(const m of marks.rows)facts.get(pairKey(m))?.extras.push({kind:m.kind,subjectKey:m.subjectKey,sellerCaused:m.sellerCaused});
 return facts;
}

/** Engine output of a client from its facts. */
export function earningsOf({facts,startDate,now=new Date()}:{facts:ClientFacts;startDate:Date|null;now?:Date}):ClientEarningsOutput {
 const link=facts.link;
 return clientEarnings({userId:facts.userId,vertical:facts.vertical,linkConfirmed:link?.status==='confirmed',attribution:link?.attribution??null,commissionBase:link?.commissionBase??'list',
  fichaCompleta:!!link?.fichaCompleta,startDate,credits:facts.credits,refunds:facts.refunds,extras:facts.extras,now});
}
/** Batch months of a client as if it were attributed (they depend only on its payments and decisions), so a previous seller's batches can be recalculated. */
const batchMonthsOf=({facts,startDate,now}:{facts:ClientFacts;startDate:Date;now:Date})=>clientEarnings({userId:facts.userId,vertical:facts.vertical,linkConfirmed:true,attribution:'seller',
 commissionBase:'list',fichaCompleta:false,startDate,credits:facts.credits,refunds:facts.refunds,extras:facts.extras,now}).batches.map(b=>b.month);

/** Stable key of a seller for quantity source keys: `u<users.id>` (an email change must not move the keys). */
export async function sellerKeyOf(database:Reader,email:string):Promise<string> {
 const user=await database.selectFrom('users').select('id').where(sql<boolean>`lower(email)=lower(${email})`).executeTakeFirst();
 return user?`u${user.id}`:email;
}

type StoredRow=StoredEarning&{userId:string|null;vertical:string|null};
const storedSelect=sql`SELECT seller_email,source_key,concept,amount,earned_month,batch_month,account_id::text AS account_id,user_id,vertical FROM seller_earnings`;

/** Inserts the planned rows of a client or batch. */
async function insertPlanned(trx:Trx,{planned,client}:{planned:ReturnType<typeof planLedger>;client:ClientRef|null}):Promise<number> {
 if(!planned.length)return 0;
 await trx.insertInto('sellerEarnings').values(planned.map(p=>({sellerEmail:p.sellerEmail,accountId:p.accountId,userId:client?.userId??null,vertical:client?.vertical??null,
  concept:p.concept,amount:p.amount,earnedMonth:p.earnedMonth,sourceKey:p.sourceKey,batchMonth:p.batchMonth,retroactive:p.retroactive}))).execute();
 return planned.length;
}

/** Result of a reconciliation: rows inserted. */
export type ReconcileResult={inserted:number};

/** A seller's batch. */
type BatchRef={sellerEmail:string;batchMonth:string};
const batchId=(b:BatchRef)=>`${b.sellerEmail.toLowerCase()}\u0000${b.batchMonth}`;

/** Reconciles the rows of one client (no batches) and returns the batches it touches. */
async function reconcileClientRows(trx:Trx,{userId,vertical,now,startDate,previousSellerEmail}:ClientRef&{now:Date;startDate:Date;previousSellerEmail?:string|null}):Promise<{inserted:number;batches:BatchRef[]}> {
 const facts=(await loadClientFacts(trx,[{userId,vertical}])).get(pairKey({userId,vertical}))!;
 const out=earningsOf({facts,startDate,now});
 const sellerEmail=facts.link?.attribution==='seller'?facts.link.sellerEmail:null;
 const desired:DesiredEarning[]=sellerEmail?out.lines.map(line=>({...line,sellerEmail,accountId:facts.link?.accountId??null})):[];
 const stored=(await sql<StoredRow>`${storedSelect} WHERE user_id=${userId} AND vertical=${vertical} AND concept<>'quantity'`.execute(trx)).rows;
 const inserted=await insertPlanned(trx,{planned:planLedger({desired,stored,currentMonth:argentinaMonth(now)}),client:{userId,vertical}});
 const batches=new Map<string,BatchRef>();
 const add=(b:BatchRef)=>batches.set(batchId(b),b);
 for(const row of stored)if(row.batchMonth)add({sellerEmail:row.sellerEmail,batchMonth:row.batchMonth});
 if(sellerEmail)for(const b of out.batches)add({sellerEmail,batchMonth:b.month});
 // The previous seller's batches are recalculated even when the client left no rows (a client with a fee of 0 still counts in a batch).
 if(previousSellerEmail)for(const month of batchMonthsOf({facts,startDate,now}))add({sellerEmail:previousSellerEmail,batchMonth:month});
 return {inserted,batches:[...batches.values()]};
}

/**
 * Reconciles one client and then the quantity batches it touches: the batch it belonged to for every seller that has rows of it, the
 * batch of `previousSellerEmail` (the seller before a re-attribution, read by the caller before the change) and its current batch for
 * its current seller. Needs the processor lock. No-op without a start date.
 */
export async function reconcileClientEarnings(trx:Trx,{userId,vertical,now=new Date(),previousSellerEmail=null}:ClientRef&{now?:Date;previousSellerEmail?:string|null}):Promise<ReconcileResult> {
 const startDate=hospedaEarningsStartDate();
 if(!startDate)return {inserted:0};
 const result=await reconcileClientRows(trx,{userId,vertical,now,startDate,previousSellerEmail});
 let inserted=result.inserted;
 for(const batch of result.batches)inserted+=(await reconcileBatchEarnings(trx,{...batch,now})).inserted;
 return {inserted};
}

/**
 * «Recalcular ganancias» (admin): reconciles every client with a confirmed link or rows in the ledger, then every batch with a stored bonus
 * or a current client. Idempotent: a second run inserts nothing. Corrects the ledger after a start date change or an expired reimputation
 * grace window. Needs the processor lock. No-op without a start date.
 */
export async function recalculateAllEarnings(trx:Trx,{now=new Date()}:{now?:Date}={}):Promise<ReconcileResult&{clients:number;batches:number}> {
 const startDate=hospedaEarningsStartDate();
 if(!startDate)return {inserted:0,clients:0,batches:0};
 const clients=(await sql<ClientRef>`SELECT user_id,vertical FROM hospeda_links WHERE status='confirmed'
   UNION SELECT user_id,vertical FROM seller_earnings WHERE user_id IS NOT NULL AND vertical IS NOT NULL`.execute(trx)).rows;
 const batches=new Map<string,BatchRef>();
 let inserted=0;
 for(const client of clients){
  const result=await reconcileClientRows(trx,{...client,now,startDate});
  inserted+=result.inserted;
  for(const b of result.batches)batches.set(batchId(b),b);
 }
 for(const b of (await sql<BatchRef>`SELECT DISTINCT seller_email,batch_month FROM seller_earnings WHERE concept='quantity'`.execute(trx)).rows)batches.set(batchId(b),b);
 for(const batch of batches.values())inserted+=(await reconcileBatchEarnings(trx,{...batch,now})).inserted;
 return {inserted,clients:clients.length,batches:batches.size};
}

/** Engine output of every client currently attributed to a seller (confirmed links of earning verticals). */
export async function sellerClientEarnings(database:Reader,{sellerEmail,startDate,now=new Date()}:{sellerEmail:string;startDate:Date|null;now?:Date}):Promise<{facts:ClientFacts;out:ClientEarningsOutput}[]> {
 if(!startDate)return [];
 const pairs=await database.selectFrom('hospedaLinks').select(['userId','vertical']).where('status','=','confirmed').where('attribution','=','seller')
  .where(sql<boolean>`lower(seller_email)=lower(${sellerEmail})`).where('vertical','in',[...EARNING_VERTICALS]).execute();
 const facts=await loadClientFacts(database,pairs);
 return [...facts.values()].map(f=>({facts:f,out:earningsOf({facts:f,startDate,now})}));
}

/** Quantity bonus of a seller's batch from the current facts. */
export async function batchProgress(database:Reader,{sellerEmail,batchMonth,startDate,now=new Date()}:{sellerEmail:string;batchMonth:string;startDate:Date|null;now?:Date}):Promise<BatchQuantityOutput> {
 const clients=(await sellerClientEarnings(database,{sellerEmail,startDate,now})).map(({facts,out})=>({userId:facts.userId,vertical:facts.vertical,batches:out.batches}));
 return batchQuantityEarnings({sellerKey:await sellerKeyOf(database,sellerEmail),batchMonth,clients});
}

/** Reconciles the quantity bonus of one seller and batch. Needs the processor lock. No-op without a start date. */
export async function reconcileBatchEarnings(trx:Trx,{sellerEmail,batchMonth,now=new Date()}:{sellerEmail:string;batchMonth:string;now?:Date}):Promise<ReconcileResult> {
 const startDate=hospedaEarningsStartDate();
 if(!startDate)return {inserted:0};
 const bonus=await batchProgress(trx,{sellerEmail,batchMonth,startDate,now});
 const desired:DesiredEarning[]=bonus.lines.map(line=>({...line,sellerEmail,accountId:null}));
 const stored=(await sql<StoredRow>`${storedSelect} WHERE lower(seller_email)=lower(${sellerEmail}) AND batch_month=${batchMonth} AND concept='quantity'`.execute(trx)).rows;
 return {inserted:await insertPlanned(trx,{planned:planLedger({desired,stored,currentMonth:argentinaMonth(now)}),client:null})};
}

/** Event types whose processing may change a client's earnings. */
const EARNING_EVENT_TYPES=new Set(['payment.credited','payment.released','payment.refunded','payment.chargeback_reversed']);
/**
 * Processor hook: reconciles the client of a processed payment event (live or historical) when it has a confirmed link or rows in the
 * ledger. Other events never change earnings by themselves (complements and upgrades wait for the admin decision).
 */
export async function reconcileAfterHospedaEvent(trx:Trx,{type,subjectUserId,subjectVertical}:{type:string;subjectUserId:string|null;subjectVertical:string|null}):Promise<void> {
 if(!EARNING_EVENT_TYPES.has(type)||!subjectUserId||!subjectVertical||!hospedaEarningsStartDate())return;
 const relevant=await sql<{n:number}>`SELECT (EXISTS(SELECT 1 FROM hospeda_links WHERE user_id=${subjectUserId} AND vertical=${subjectVertical} AND status='confirmed')
   OR EXISTS(SELECT 1 FROM seller_earnings WHERE user_id=${subjectUserId} AND vertical=${subjectVertical}))::int AS n`.execute(trx);
 if(relevant.rows[0]?.n)await reconcileClientEarnings(trx,{userId:subjectUserId,vertical:subjectVertical});
}


/** Days back the grace sweep looks for releases (the 30-day grace plus a margin, so a missed day is caught up). */
const GRACE_SWEEP_LOOKBACK_DAYS=40;
/**
 * Daily sweep (spec 113): reconciles the clients with a reimputed / other release whose grace window has expired and no re-credit, so the
 * ledger matches the live views without «Recalcular ganancias». Idempotent (a client already compensated inserts nothing). Needs the
 * processor lock. No-op without a start date.
 */
export async function sweepReimputationGrace(trx:Trx,{now=new Date()}:{now?:Date}={}):Promise<ReconcileResult&{clients:number}> {
 if(!hospedaEarningsStartDate())return {inserted:0,clients:0};
 const rows=(await sql<ClientRef&{releasedAt:Date}>`SELECT p.user_id,p.vertical,p.released_at FROM hospeda_payments p
   WHERE p.released_at IS NOT NULL AND coalesce(p.release_reason,'other')<>'refund' AND p.released_at>=${new Date(now.getTime()-GRACE_SWEEP_LOOKBACK_DAYS*86_400_000)}
    AND NOT EXISTS(SELECT 1 FROM hospeda_payments again WHERE again.chain_id=p.chain_id AND again.sequence=p.sequence AND again.subscription_class=p.subscription_class
     AND again.kind=p.kind AND again.released_at IS NULL)`.execute(trx)).rows;
 const due=[...new Map(rows.filter(r=>reimputeGraceExpired({releasedAt:new Date(r.releasedAt),now})).map(r=>[pairKey(r),{userId:r.userId,vertical:r.vertical}])).values()];
 let inserted=0;
 for(const client of due)inserted+=(await reconcileClientEarnings(trx,{...client,now})).inserted;
 return {inserted,clients:due.length};
}
