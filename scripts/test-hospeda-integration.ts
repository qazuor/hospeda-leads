import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {handle as receive} from '../src/endpoints/hospedaEvents';
import {syncGET,reprocessPOST,skipPOST} from '../src/endpoints/admin_hospeda';
import type {EventActionOutput,SyncOutput} from '../src/endpoints/admin_hospeda.schema';
import {kickHospedaProcessor,storeHospedaEvent,HOSPEDA_MAX_ATTEMPTS} from '../src/helpers/hospedaProcessor';
import {pullHospedaEvents} from '../src/helpers/hospedaPull';
import {hospedaEnvelopeSchema} from '../src/helpers/hospedaContract';
import {signHospedaBody} from '../src/helpers/hospedaSignature';
import {setStateChangeOrigin} from '../src/helpers/businessWorkflow';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError} from './spec111TestKit';
import {envelope,nextSeq,planRef,sampleData} from './lib/hospedaFixtures';
import {statusFromProjection} from '../src/helpers/hospedaLinkRules';

/** Spec 113 phase 1a: Hospeda event reception, processor, projections, pull and admin diagnostics. */
const SECRET='hospeda-integration-test-secret';
const savedEnv=Object.fromEntries(['HOSPEDA_INTEGRATION_ENABLED','HOSPEDA_WEBHOOK_SECRET','HOSPEDA_API_URL','HOSPEDA_INTEGRATION_KEY'].map(k=>[k,process.env[k]]));
for(const k of Object.keys(savedEnv))delete process.env[k];
const uid=(tag:string)=>`${tag}-${stamp}`;
type Envelope=ReturnType<typeof envelope>;

/** Posts a push the way Hospeda does; `sign:false` sends a wrong signature. */
async function push(body:string|Envelope,{sign=true,contentType='application/json',timestamp=String(Math.floor(Date.now()/1000))}:{sign?:boolean;contentType?:string;timestamp?:string}={}) {
 const raw=typeof body==='string'?body:JSON.stringify(body);
 const signature=sign?signHospedaBody({rawBody:raw,timestamp,secret:SECRET}):signHospedaBody({rawBody:raw,timestamp,secret:'wrong'});
 const response=await receive(new Request('http://localhost/_api/integrations/hospeda/events',{method:'POST',body:raw,headers:{'Content-Type':contentType,'X-Hospeda-Timestamp':timestamp,'X-Hospeda-Signature':signature}}));
 return {status:response.status,data:await response.json() as {received?:boolean;duplicate?:boolean;error?:string}};
}
/** Stores events directly (no HTTP) and waits for the processor. */
async function deliver(...events:Envelope[]) {
 for(const event of events)await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'});
 await kickHospedaProcessor();
}
const eventRow=(id:string)=>db.selectFrom('hospedaEvents').selectAll().where('eventId','=',id).executeTakeFirstOrThrow();
const client=(userId:string,vertical='accommodation')=>db.selectFrom('hospedaClients').selectAll().where('userId','=',userId).where('vertical','=',vertical).executeTakeFirst();
const payment=(creditId:string)=>db.selectFrom('hospedaPayments').selectAll().where('creditId','=',creditId).executeTakeFirstOrThrow();

try{
 const admin=await makeUser({role:'admin',tag:'hi-admin'}),seller=await makeUser({role:'user',tag:'hi-seller'});

 // --- Migration 079: «En prueba» is a status but not a client; new task / notice kinds; origin hospeda in the journal ---
 const account=await makeAccount({assignedUserEmail:seller.email,status:'sold_pending'});
 await db.transaction().execute(async trx=>{
  await setStateChangeOrigin(trx,{origin:'hospeda',cause:'Vínculo confirmado con Hospeda (en prueba)'});
  await trx.updateTable('crmAccounts').set({status:'trial'}).where('id','=',account).execute();
 });
 let row=await db.selectFrom('crmAccounts').select(['status','isClient','commercialStatus','clientSince']).where('id','=',account).executeTakeFirstOrThrow();
 assert.deepEqual([row.status,row.isClient,row.commercialStatus,row.clientSince],['trial',false,'prospect',null],'trial is not a client');
 const journal=(await sql<{origin:string;cause:string;after:string}>`SELECT metadata->>'origin' AS origin,metadata->>'cause' AS cause,metadata->'after'->>'status' AS after FROM crm_commercial_journal WHERE account_id=${account} ORDER BY id DESC LIMIT 1`.execute(db)).rows[0];
 assert.deepEqual(journal,{origin:'hospeda',cause:'Vínculo confirmado con Hospeda (en prueba)',after:'trial'});
 await db.updateTable('crmAccounts').set({status:'client'}).where('id','=',account).execute();
 row=await db.selectFrom('crmAccounts').select(['status','isClient','commercialStatus','clientSince']).where('id','=',account).executeTakeFirstOrThrow();
 assert.deepEqual([row.isClient,row.commercialStatus,row.clientSince!==null],[true,'client',true],'trial → client still converts');
 await db.insertInto('crmTasks').values({accountId:account,title:'Se le terminó la prueba sin pagar: contactalo',typeId:'followup',assignedUserEmail:seller.email,dueDate:'2027-01-02',kind:'trial_ended',origin:'automatic'}).execute();
 for(const kind of ['hospeda_link_decided','payout_recorded'] as const)await db.insertInto('crmNotices').values({userEmail:seller.email,kind,title:'x'}).execute();
 await assert.rejects(db.updateTable('crmAccounts').set({status:'paused' as never}).where('id','=',account).execute(),/crm_accounts_status_check/);

 // --- Reception: status codes ---
 const first=envelope({type:'user.created',userId:uid('u-push'),data:{...sampleData['user.created'],userId:uid('u-push')}});
 assert.equal((await push(first)).status,503,'integration off → 503');
 process.env.HOSPEDA_INTEGRATION_ENABLED='1';
 assert.equal((await push(first)).status,503,'no secret → 503');
 process.env.HOSPEDA_WEBHOOK_SECRET=SECRET;
 assert.equal((await push(first,{sign:false})).status,401,'bad signature');
 assert.equal((await push(first,{timestamp:String(Math.floor(Date.now()/1000)-301)})).status,401,'stale timestamp');
 assert.equal((await push('x'.repeat(256*1024+1))).status,413,'over 256 KiB');
 assert.equal((await push(first,{contentType:'text/plain'})).status,415,'not JSON content type');
 assert.equal((await push('{not json')).status,415,'unparseable JSON');
 const invalid=await push({...first,id:'nope'} as unknown as Envelope);
 assert.deepEqual([invalid.status,invalid.data.error],[400,'Invalid event envelope']);
 const stored=await push(first);
 assert.deepEqual([stored.status,stored.data],[200,{received:true,duplicate:false}]);
 const duplicate=await push(first);
 assert.deepEqual([duplicate.status,duplicate.data],[200,{received:true,duplicate:true}],'same event twice is idempotent');
 await kickHospedaProcessor();
 assert.equal((await db.selectFrom('hospedaEvents').select(sql<number>`count(*)::int`.as('n')).where('eventId','=',first.id).executeTakeFirstOrThrow()).n,1);
 const pushed=await eventRow(first.id);
 assert.equal(pushed.receivedVia,'push');assert.ok(pushed.processedAt,'processed after the response');
 assert.equal((await db.selectFrom('hospedaUsers').select('email').where('userId','=',uid('u-push')).executeTakeFirstOrThrow()).email,'owner@example.com');

 // --- Unknown types and versions: stored and processed without effect ---
 const unknown=envelope({type:'invoice.issued',userId:uid('u-unknown'),data:{anything:true}}),future=envelope({type:'payment.credited',version:2,userId:uid('u-unknown'),data:{whatever:1}});
 await deliver(unknown,future);
 for(const id of [unknown.id,future.id]){const r=await eventRow(id);assert.ok(r.processedAt&&!r.processError,'unknown event is a processed no-op');}

 // --- Order per subject and failure isolation across subjects ---
 const a=uid('u-order-a'),b=uid('u-order-b');
 const poison=envelope({type:'trial.started',userId:a,data:{trialId:'t-a'}});// endsAt/startedAt missing → ZodError
 const blocked=envelope({type:'trial.started',userId:a,data:{trialId:'t-a2',startedAt:'2027-01-01T00:00:00.000Z',endsAt:'2027-01-31T00:00:00.000Z'}});
 const other=envelope({type:'trial.started',userId:b,data:{trialId:'t-b',startedAt:'2027-01-01T00:00:00.000Z',endsAt:'2027-01-31T00:00:00.000Z'}});
 await deliver(poison,blocked,other);
 const poisoned=await eventRow(poison.id);
 assert.equal(poisoned.processedAt,null);assert.equal(poisoned.attempts,1);assert.ok(poisoned.processError);assert.ok(poisoned.nextAttemptAt&&poisoned.nextAttemptAt>new Date(),'backoff scheduled');
 assert.equal((await eventRow(blocked.id)).processedAt,null,'a later event of the same subject waits');
 assert.equal((await eventRow(blocked.id)).attempts,0);
 assert.ok((await eventRow(other.id)).processedAt,'another subject is not blocked');
 assert.equal((await client(b))?.trialStatus,'active');
 assert.equal(await client(a),undefined);

 // After the maximum attempts it stays failed (visible) and is not retried.
 await db.updateTable('hospedaEvents').set({attempts:HOSPEDA_MAX_ATTEMPTS-1,nextAttemptAt:null}).where('eventId','=',poison.id).execute();
 await kickHospedaProcessor();
 assert.deepEqual([(await eventRow(poison.id)).attempts,(await eventRow(poison.id)).nextAttemptAt],[HOSPEDA_MAX_ATTEMPTS,null]);
 await kickHospedaProcessor();
 assert.equal((await eventRow(poison.id)).attempts,HOSPEDA_MAX_ATTEMPTS,'given up: no more retries');

 // --- Admin diagnostics, reprocess and skip (permissions) ---
 const sync=(user=admin)=>call<SyncOutput&ApiError>(syncGET,{user,path:'/_api/admin/hospeda/sync'});
 const reprocess=(body:Record<string,unknown>,user=admin)=>call<EventActionOutput&ApiError>(reprocessPOST,{user,path:'/_api/admin/hospeda/events/reprocess',body});
 const skip=(body:Record<string,unknown>,user=admin)=>call<EventActionOutput&ApiError>(skipPOST,{user,path:'/_api/admin/hospeda/events/skip',body});
 expectStatus(await sync(seller),403,'seller cannot read diagnostics');
 expectStatus(await reprocess({eventId:poison.id},seller),403,'seller cannot reprocess');
 expectStatus(await skip({eventId:poison.id,reason:'Evento roto'},seller),403,'seller cannot skip');
 const diagnostics=expectStatus(await sync(),200,'admin diagnostics');
 const listed=diagnostics.failed.find(item=>item.eventId===poison.id);
 assert.ok(listed&&listed.givenUp&&listed.type==='trial.started'&&listed.subjectUserId===a&&listed.attempts===HOSPEDA_MAX_ATTEMPTS);
 assert.ok(!('data' in listed),'no raw data in diagnostics');
 assert.ok(diagnostics.counts.givenUp>=1&&diagnostics.counts.pending>=2);
 assert.deepEqual(diagnostics.config,{enabled:true,pushConfigured:true,pullConfigured:false});
 expectStatus(await reprocess({eventId:poison.id}),200,'reprocess');
 await kickHospedaProcessor();
 assert.equal((await eventRow(poison.id)).attempts,1,'reprocess restarts from attempt zero (and fails again: the data is invalid)');
 expectStatus(await skip({eventId:poison.id,reason:'x'}),400,'skip needs a reason');
 expectStatus(await skip({eventId:poison.id,reason:'Payload roto en Hospeda, ya avisamos'}),200,'skip');
 await kickHospedaProcessor();
 const skipped=await eventRow(poison.id);
 assert.deepEqual([!!skipped.processedAt,skipped.skippedByEmail,skipped.skipReason],[true,admin.email,'Payload roto en Hospeda, ya avisamos'],'who and why');
 assert.ok((await eventRow(blocked.id)).processedAt,'skipping unblocks the subject');
 assert.equal((await client(a))?.trialId,'t-a2');
 expectStatus(await reprocess({eventId:poison.id}),409,'a processed event cannot be reprocessed');
 expectStatus(await skip({eventId:poison.id,reason:'Otra vez'}),409,'nor skipped twice');

 // --- Stale and historical events never overwrite newer state ---
 const c=uid('u-stale');
 await deliver(
  envelope({type:'trial.started',userId:c,occurredAt:'2027-01-01T00:00:00.000Z',data:{trialId:'t-c',startedAt:'2027-01-01T00:00:00.000Z',endsAt:'2027-01-31T00:00:00.000Z'}}),
  envelope({type:'trial.ended',userId:c,occurredAt:'2027-01-31T00:00:00.000Z',data:{trialId:'t-c',outcome:'expired',endedAt:'2027-01-31T00:00:00.000Z'}}),
  envelope({type:'trial.started',userId:c,occurredAt:'2027-01-01T00:00:00.000Z',historical:true,data:{trialId:'t-c',startedAt:'2027-01-01T00:00:00.000Z',endsAt:'2027-01-31T00:00:00.000Z'}}),
  envelope({type:'user.updated',userId:c,occurredAt:'2027-01-10T00:00:00.000Z',data:{...sampleData['user.updated'],userId:c,email:'new@example.com'}}),
  envelope({type:'user.created',userId:c,occurredAt:'2026-12-01T00:00:00.000Z',historical:true,data:{...sampleData['user.created'],userId:c,email:'old@example.com'}}),
 );
 assert.deepEqual([(await client(c))?.trialStatus,(await client(c))?.trialEndedAt?.toISOString()],['expired','2027-01-31T00:00:00.000Z'],'a late trial.started does not reopen the trial');
 assert.equal((await db.selectFrom('hospedaUsers').select('email').where('userId','=',c).executeTakeFirstOrThrow()).email,'new@example.com','an older user event does not overwrite');

 // --- Subscriptions: principal chain, complement chain, plan change ---
 const s=uid('u-sub');
 await deliver(
  envelope({type:'subscription.created',userId:s,occurredAt:'2027-01-01T00:00:00.000Z',data:{...sampleData['subscription.created'],subscriptionId:'sub-s',chainId:'chain-s'}}),
  envelope({type:'subscription.created',userId:s,occurredAt:'2027-01-02T00:00:00.000Z',data:{...sampleData['subscription.created'],subscriptionId:'addon-s',chainId:'chain-addon',class:'COMPLEMENTO',plan:null,
   addon:{addonId:'ad-1',slug:'destacado',name:'Destacado',chargeKind:'PERIODICO',cycle:'monthly',priceMinor:300000}}}),
  envelope({type:'subscription.status_changed',userId:s,occurredAt:'2027-01-03T00:00:00.000Z',data:{subscriptionId:'addon-s',chainId:'chain-addon',from:'ACTIVE',to:'CANCELLED',cancellationReason:null,serviceEndsAt:null}}),
  envelope({type:'subscription.plan_changed',userId:s,occurredAt:'2027-01-10T00:00:00.000Z',data:{...sampleData['subscription.plan_changed'],chainId:'chain-s',fromSubscriptionId:'sub-s',toSubscriptionId:'sub-s2'}}),
  envelope({type:'subscription.status_changed',userId:s,occurredAt:'2027-01-11T00:00:00.000Z',data:{subscriptionId:'sub-s2',chainId:'chain-s',from:'ACTIVE',to:'PAST_DUE',cancellationReason:null,serviceEndsAt:null}}),
 );
 const sub=await client(s);
 assert.deepEqual([sub?.chainId,sub?.subscriptionId,sub?.subscriptionStatus,sub?.planSlug,sub?.monthlyListAmountMinor,sub?.cycleMonths],['chain-s','sub-s2','PAST_DUE','professional','2500000',1],'complement status never touches the client');

 // --- Successions (Hospeda: the current subscription is the root, or the toSubscriptionId of the last plan_changed by seq) ---
 const subCreated=(userId:string,subscriptionId:string,chainId:string,status:string,occurredAt:string,plan:Record<string,unknown>=planRef())=>envelope({type:'subscription.created',userId,occurredAt,data:{...sampleData['subscription.created'],subscriptionId,chainId,status,plan}});
 const subMoved=(userId:string,subscriptionId:string,chainId:string,from:string|null,to:string,occurredAt:string)=>envelope({type:'subscription.status_changed',userId,occurredAt,data:{subscriptionId,chainId,from,to,cancellationReason:null,serviceEndsAt:null}});
 const subSucceeded=(userId:string,chainId:string,fromSubscriptionId:string,toSubscriptionId:string,occurredAt:string)=>envelope({type:'subscription.plan_changed',userId,occurredAt,data:{...sampleData['subscription.plan_changed'],chainId,fromSubscriptionId,toSubscriptionId,direction:'cycle_change',effectiveAt:occurredAt}});
 const subState=async(userId:string)=>{const c=await client(userId);return [c?.subscriptionId,c?.subscriptionStatus];};
 // Live cycle change seen on Hospeda staging: the successor is created and activated, then the old one is cancelled, then plan_changed.
 const sc=uid('u-cycle');
 await deliver(subCreated(sc,'old-c','old-c','PENDING_AUTHORIZATION','2027-01-01T00:00:00.000Z'),subMoved(sc,'old-c','old-c','PENDING_AUTHORIZATION','ACTIVE','2027-01-01T00:05:00.000Z'),
  subCreated(sc,'new-c','old-c','PENDING_AUTHORIZATION','2027-01-01T00:10:00.000Z'));
 assert.deepEqual(await subState(sc),['old-c','ACTIVE'],'a pending successor is not current: the client keeps the old subscription');
 await deliver(subMoved(sc,'new-c','old-c','PENDING_AUTHORIZATION','ACTIVE','2027-01-01T00:15:00.000Z'));
 assert.deepEqual(await subState(sc),['old-c','ACTIVE'],'the successor status before plan_changed does not touch the client');
 await deliver(subMoved(sc,'old-c','old-c','ACTIVE','CANCELLED','2027-01-01T01:00:00.000Z'));
 assert.deepEqual(await subState(sc),['old-c','ACTIVE'],'the old subscription ending while its successor lives does not mark the client lost');
 await deliver(subSucceeded(sc,'old-c','old-c','new-c','2027-01-01T01:00:00.100Z'));
 assert.deepEqual(await subState(sc),['new-c','ACTIVE'],'plan_changed makes the successor current with its last known state, not the cancelled old one');
 await deliver(subMoved(sc,'new-c','old-c','ACTIVE','PAST_DUE','2027-01-02T00:00:00.000Z'));
 assert.deepEqual(await subState(sc),['new-c','PAST_DUE'],'after the succession the successor drives the client status');
 // Abandoned checkout: the successor ends ABANDONED, no plan_changed, the old subscription stays alive.
 const sa=uid('u-abandon');
 await deliver(subCreated(sa,'old-a','old-a','ACTIVE','2027-01-01T00:00:00.000Z'),subCreated(sa,'try-a','old-a','PENDING_AUTHORIZATION','2027-01-03T00:00:00.000Z'),
  subMoved(sa,'try-a','old-a','PENDING_AUTHORIZATION','ABANDONED','2027-01-04T00:00:00.000Z'));
 assert.deepEqual(await subState(sa),['old-a','ACTIVE'],'an abandoned successor never changes the client');
 await deliver(subMoved(sa,'old-a','old-a','ACTIVE','PAUSED','2027-01-05T00:00:00.000Z'));
 assert.deepEqual(await subState(sa),['old-a','PAUSED'],'after an abandoned checkout the old subscription still drives the client');
 // Retries: the first attempt is ABANDONED before the second one is created; the second succeeds. Root id differs from the chain id here,
 // like in the other fixtures, and the successor carries a service end date.
 const sr=uid('u-retry');
 await deliver(subCreated(sr,'sub-r','chain-r','ACTIVE','2027-01-01T00:00:00.000Z'),subCreated(sr,'try-r1','chain-r','PENDING_AUTHORIZATION','2027-01-02T00:00:00.000Z'),
  subMoved(sr,'try-r1','chain-r','PENDING_AUTHORIZATION','ABANDONED','2027-01-03T00:00:00.000Z'),subCreated(sr,'try-r2','chain-r','PENDING_AUTHORIZATION','2027-01-03T00:00:01.000Z'),
  envelope({type:'subscription.status_changed',userId:sr,occurredAt:'2027-01-04T00:00:00.000Z',data:{subscriptionId:'try-r2',chainId:'chain-r',from:'PENDING_AUTHORIZATION',to:'ACTIVE',cancellationReason:null,serviceEndsAt:'2027-02-04T00:00:00.000Z'}}),
  subMoved(sr,'sub-r','chain-r','ACTIVE','CANCELLED','2027-01-04T00:00:01.000Z'),subSucceeded(sr,'chain-r','sub-r','try-r2','2027-01-04T00:00:01.000Z'));
 assert.deepEqual(await subState(sr),['try-r2','ACTIVE'],'a retried checkout ends on the attempt that succeeded');
 assert.equal((await client(sr))?.serviceEndsAt?.toISOString(),'2027-02-04T00:00:00.000Z','the adopted state keeps the successor service end');
 await deliver(subMoved(sr,'try-r2','chain-r','ACTIVE','CANCELLED','2027-03-01T00:00:00.000Z'));
 assert.deepEqual(await subState(sr),['try-r2','CANCELLED'],'once current, the successor ending is a real loss (the abandoned attempt is not a live successor)');
 // The old subscription dies before the successor activates: plan_changed points at a successor that is still PENDING_AUTHORIZATION.
 const sd=uid('u-died');
 await deliver(subCreated(sd,'old-d','old-d','ACTIVE','2027-01-01T00:00:00.000Z'),subCreated(sd,'new-d','old-d','PENDING_AUTHORIZATION','2027-01-03T00:00:00.000Z'),
  subMoved(sd,'old-d','old-d','ACTIVE','CANCELLED','2027-01-05T00:00:00.000Z'),subSucceeded(sd,'old-d','old-d','new-d','2027-01-05T00:00:00.000Z'));
 assert.deepEqual(await subState(sd),['new-d','PENDING_AUTHORIZATION'],'a plan_changed does not prove the successor is active');
 // Backfill order: root created, successor created, both current-state status events, then plan_changed (effectiveAt earlier than the status events).
 const sb=uid('u-backfill');
 await deliver(subCreated(sb,'old-b','old-b','ACTIVE','2026-06-01T00:00:00.000Z'),subCreated(sb,'new-b','old-b','PENDING_AUTHORIZATION','2026-09-01T00:00:00.000Z'),
  subMoved(sb,'old-b','old-b',null,'CANCELLED','2027-01-10T00:00:00.000Z'),subMoved(sb,'new-b','old-b',null,'ACTIVE','2027-01-10T00:00:00.000Z'),subSucceeded(sb,'old-b','old-b','new-b','2026-09-02T00:00:00.000Z'));
 assert.deepEqual(await subState(sb),['new-b','ACTIVE'],'a backfilled succession ends on the successor current state');

 // Issue #452: the plan shown for a chain is the current subscription's plan (contract §6), not the root's.
 const historical=(e:ReturnType<typeof envelope>)=>({...e,historical:true});
 const pro=planRef({planId:'plan-pro',planSlug:'professional',planName:'Profesional',planVersionId:'pv-pro-1',listAmountMinor:2500000,monthlyListAmountMinor:2500000});
 const planOf=async(userId:string)=>(await client(userId))?.planName;
 const pc=(userId:string,chainId:string,from:string,to:string,occurredAt:string)=>envelope({type:'subscription.plan_changed',userId,occurredAt,data:{...sampleData['subscription.plan_changed'],chainId,fromSubscriptionId:from,toSubscriptionId:to,to:pro,effectiveAt:occurredAt}});
 const sw=uid('u-plan');
 await deliver(subCreated(sw,'root-w','root-w','ACTIVE','2027-01-01T00:00:00.000Z'),subCreated(sw,'next-w','root-w','PENDING_AUTHORIZATION','2027-01-02T00:00:00.000Z',pro));
 assert.equal(await planOf(sw),'Básico','a pending successor without plan_changed keeps the root plan');
 await deliver(subMoved(sw,'next-w','root-w','PENDING_AUTHORIZATION','ACTIVE','2027-01-02T00:05:00.000Z'),subMoved(sw,'root-w','root-w','ACTIVE','CANCELLED','2027-01-02T00:06:00.000Z'),pc(sw,'root-w','root-w','next-w','2027-01-02T00:06:00.000Z'));
 assert.deepEqual([await planOf(sw),...await subState(sw)],['Profesional','next-w','ACTIVE'],'root → successor with plan_changed shows the successor plan and status');
 // The plan_changed reaches the CRM before the root creation (unordered push, or the root backfilled later with a higher seq): the plan must not fall back to the root.
 const so=uid('u-plan-late');
 const lateRoot=subCreated(so,'root-o','root-o','ACTIVE','2027-01-01T00:00:00.000Z'),lateNext=subCreated(so,'next-o','root-o','PENDING_AUTHORIZATION','2027-01-02T00:00:00.000Z',pro);
 const lateActive=subMoved(so,'next-o','root-o','PENDING_AUTHORIZATION','ACTIVE','2027-01-02T00:05:00.000Z'),lateChange=pc(so,'root-o','root-o','next-o','2027-01-02T00:06:00.000Z');
 await deliver(lateChange);
 await deliver(historical(lateRoot),historical(lateNext),historical(lateActive));
 assert.deepEqual([await planOf(so),...await subState(so)],['Profesional','next-o','ACTIVE'],'a plan_changed processed before the root creation still makes the successor current');
 const lateRow=await client(so);
 assert.deepEqual([lateRow?.chainId,lateRow?.planOccurredAt?.toISOString()],['root-o','2027-01-02T00:06:00.000Z'],'the late creations keep the chain and the plan_changed instant');
 // Pre-existing row without a chain (created by a trial or a payment): it is unclaimed, so a late plan_changed takes it and the late root cannot override it.
 const lateTrial=uid('u-plan-trial');
 await deliver(envelope({type:'trial.started',userId:lateTrial,occurredAt:'2026-12-20T00:00:00.000Z',data:{trialId:'t-late',startedAt:'2026-12-20T00:00:00.000Z',endsAt:'2027-01-19T00:00:00.000Z'}}));
 assert.equal((await client(lateTrial))?.chainId,null,'a trial creates the client row without a chain');
 await deliver(pc(lateTrial,'root-t','root-t','next-t','2027-01-02T00:06:00.000Z'));
 await deliver(historical(subCreated(lateTrial,'root-t','root-t','ACTIVE','2027-01-01T00:00:00.000Z')),historical(subCreated(lateTrial,'next-t','root-t','PENDING_AUTHORIZATION','2027-01-02T00:00:00.000Z',pro)),
  historical(subMoved(lateTrial,'next-t','root-t','PENDING_AUTHORIZATION','ACTIVE','2027-01-02T00:05:00.000Z')));
 const trialRow=await client(lateTrial);
 assert.deepEqual([trialRow?.planName,trialRow?.subscriptionId,trialRow?.subscriptionStatus,trialRow?.chainId,trialRow?.trialStatus],['Profesional','next-t','ACTIVE','root-t','active'],'a plan_changed over a trial row (no chain) makes the successor current and keeps the trial');
 const latePaid=uid('u-plan-paid');
 await deliver(envelope({type:'payment.credited',userId:latePaid,occurredAt:'2027-01-01T12:00:00.000Z',naturalKey:'payment.credited:credit-late-'+stamp,
  data:{...sampleData['payment.credited'],creditId:'credit-late-'+stamp,subscriptionId:'root-y',chainId:'root-y',creditedAt:'2027-01-01T12:00:00.000Z',periodStart:'2027-01-01T12:00:00.000Z'}}));
 assert.deepEqual([(await client(latePaid))?.chainId,(await client(latePaid))?.firstPaymentAt!==null],[null,true],'a payment creates the client row without a chain');
 await deliver(pc(latePaid,'root-y','root-y','next-y','2027-01-02T00:06:00.000Z'));
 await deliver(historical(subCreated(latePaid,'root-y','root-y','ACTIVE','2027-01-01T00:00:00.000Z')));
 const paidRow=await client(latePaid);
 assert.deepEqual([paidRow?.planName,paidRow?.subscriptionId,paidRow?.chainId,paidRow?.firstPaymentAt!==null],['Profesional','next-y','root-y',true],'a plan_changed over a payment row (no chain) makes the successor current');
 // The status rules read this row sanely while the successor has no status yet (chain set, subscription status still null).
 const noStatus=statusFromProjection({client:{trialStatus:paidRow?.trialStatus??null,firstPaymentAt:paidRow?.firstPaymentAt??null,subscriptionStatus:paidRow?.subscriptionStatus??null}});
 assert.equal(noStatus?.status,'client','paid with an unknown successor status is still Cliente');
 assert.equal(statusFromProjection({client:{trialStatus:'converted',firstPaymentAt:null,subscriptionStatus:null}})?.status,'trial','converted trial with no subscription status yet stays En prueba (never a loss)');
 assert.equal(statusFromProjection({client:{trialStatus:null,firstPaymentAt:null,subscriptionStatus:null}}),null,'nothing known: no change');
 // A row of ANOTHER chain is never touched by a plan_changed of a different chain.
 const otherChain=uid('u-plan-other');
 await deliver(subCreated(otherChain,'root-a','root-a','ACTIVE','2027-01-01T00:00:00.000Z'));
 await deliver(pc(otherChain,'root-b','root-b','next-b','2027-01-03T00:00:00.000Z'));
 assert.deepEqual([await planOf(otherChain),...await subState(otherChain)],['Básico','root-a','ACTIVE'],'a plan_changed of another chain leaves the row alone');
 // Reprocessing the same plan_changed (reprocess or redelivery) changes nothing.
 const again=pc(sw,'root-w','root-w','next-w','2027-01-02T00:06:00.000Z');// fresh id and seq, same content
 const beforeAgain=await client(sw);
 await deliver(again);
 const afterAgain=await client(sw);
 assert.deepEqual([afterAgain?.planName,afterAgain?.subscriptionId,afterAgain?.subscriptionStatus,afterAgain?.chainId],[beforeAgain?.planName,beforeAgain?.subscriptionId,beforeAgain?.subscriptionStatus,beforeAgain?.chainId],'the same plan_changed twice is idempotent');

 // Issue #452: an attempt that never got authorized or charged (still pending, ABANDONED) must not replace a chain that charged on the client card.
 const credit=(userId:string,chainId:string,subscriptionId:string,creditedAt:string,tag:string)=>envelope({type:'payment.credited',userId,occurredAt:creditedAt,naturalKey:`payment.credited:${tag}-${stamp}`,
  data:{...sampleData['payment.credited'],creditId:`${tag}-${stamp}`,subscriptionId,chainId,creditedAt,periodStart:creditedAt}});
 const cardOf=async(userId:string)=>{const c=await client(userId);return [c?.chainId,c?.subscriptionId,c?.subscriptionStatus,c?.planName];};
 // A chain that charged and was cancelled, then a newer chain that only ever was an attempt (the production case of 13/12): the card keeps the charged chain.
 const dn=uid('u-452-keep');
 await deliver(subCreated(dn,'sub-c1','chain-c1','ACTIVE','2027-02-01T00:00:00.000Z'),credit(dn,'chain-c1','sub-c1','2027-02-01T00:05:00.000Z','c1'),
  subMoved(dn,'sub-c1','chain-c1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dn),['chain-c1','sub-c1','CANCELLED','Básico'],'setup: the charged chain is on the card');
 await deliver(subCreated(dn,'sub-a1','chain-a1','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro));
 assert.deepEqual(await cardOf(dn),['chain-c1','sub-c1','CANCELLED','Básico'],'a pending attempt does not replace a chain that charged');
 await deliver(subMoved(dn,'sub-a1','chain-a1','PENDING_AUTHORIZATION','ABANDONED','2027-02-21T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dn),['chain-c1','sub-c1','CANCELLED','Básico'],'an abandoned attempt does not replace a chain that charged');
 assert.notEqual((await client(dn))?.firstPaymentAt,null,'the first payment of the charged chain is kept');
 // A creation-failed attempt (born directly as CHARGE_DECLINED / ABANDONED) behaves the same.
 await deliver(subCreated(dn,'sub-a2','chain-a2','ABANDONED','2027-02-22T00:00:00.000Z',pro),subCreated(dn,'sub-a3','chain-a3','CHARGE_DECLINED','2027-02-23T00:00:00.000Z',pro));
 assert.deepEqual(await cardOf(dn),['chain-c1','sub-c1','CANCELLED','Básico'],'attempts born abandoned or declined do not replace a chain that charged');
 // The attempt later gets authorized: it is now a real chain and takes the card, with its own status and plan.
 await deliver(subCreated(dn,'sub-a4','chain-a4','PENDING_AUTHORIZATION','2027-03-01T00:00:00.000Z',pro));
 assert.deepEqual(await cardOf(dn),['chain-c1','sub-c1','CANCELLED','Básico'],'a new pending chain still leaves the card alone');
 await deliver(subMoved(dn,'sub-a4','chain-a4','PENDING_AUTHORIZATION','ACTIVE','2027-03-01T00:10:00.000Z'));
 assert.deepEqual(await cardOf(dn),['chain-a4','sub-a4','ACTIVE','Profesional'],'a new chain that gets authorized takes over the card');
 await deliver(subMoved(dn,'sub-a4','chain-a4','ACTIVE','CANCELLED','2027-03-05T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dn),['chain-a4','sub-a4','CANCELLED','Profesional'],'the status keeps following the current subscription events');
 // A new chain that gets charged (a payment, no status event yet) takes over too.
 const dp=uid('u-452-pay');
 await deliver(subCreated(dp,'sub-p1','chain-p1','ACTIVE','2027-02-01T00:00:00.000Z'),credit(dp,'chain-p1','sub-p1','2027-02-01T00:05:00.000Z','p1'),subMoved(dp,'sub-p1','chain-p1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'),
  subCreated(dp,'sub-p2','chain-p2','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro));
 assert.deepEqual(await cardOf(dp),['chain-p1','sub-p1','CANCELLED','Básico'],'setup: pending attempt after a charged chain');
 await deliver(credit(dp,'chain-p2','sub-p2','2027-02-20T00:10:00.000Z','p2'));
 assert.deepEqual(await cardOf(dp),['chain-p2','sub-p2','PENDING_AUTHORIZATION','Profesional'],'a new chain that charged takes over the card');
 // When the row's chain never charged, a newer attempt still replaces it (today's behaviour), abandoned or not.
 const dv=uid('u-452-void');
 await deliver(subCreated(dv,'sub-v1','chain-v1','PENDING_AUTHORIZATION','2027-02-01T00:00:00.000Z'),subMoved(dv,'sub-v1','chain-v1','PENDING_AUTHORIZATION','ABANDONED','2027-02-02T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dv),['chain-v1','sub-v1','ABANDONED','Básico'],'setup: an abandoned chain that never charged is on the card');
 await deliver(subCreated(dv,'sub-v2','chain-v2','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro),subMoved(dv,'sub-v2','chain-v2','PENDING_AUTHORIZATION','ABANDONED','2027-02-21T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dv),['chain-v2','sub-v2','ABANDONED','Profesional'],'an abandoned chain takes the card when the current chain never charged');
 // Out-of-order delivery: the events of the abandoned (newer) chain arrive BEFORE those of the charged (older) chain.
 const dq=uid('u-452-order');
 await deliver(subCreated(dq,'sub-q2','chain-q2','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro),subMoved(dq,'sub-q2','chain-q2','PENDING_AUTHORIZATION','ABANDONED','2027-02-21T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dq),['chain-q2','sub-q2','ABANDONED','Profesional'],'setup: the abandoned attempt arrived first and the card had nothing better');
 await deliver(subCreated(dq,'sub-q1','chain-q1','ACTIVE','2027-02-01T00:00:00.000Z'),credit(dq,'chain-q1','sub-q1','2027-02-01T00:05:00.000Z','q1'),subMoved(dq,'sub-q1','chain-q1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dq),['chain-q1','sub-q1','CANCELLED','Básico'],'the charged chain that arrives late replaces the abandoned attempt that arrived first');
 // Same, with the status and the payment of the charged chain arriving before its creation.
 const dr=uid('u-452-order2');
 await deliver(subCreated(dr,'sub-r2','chain-r2','ABANDONED','2027-02-20T00:00:00.000Z',pro));
 await deliver(credit(dr,'chain-r1','sub-r1','2027-02-01T00:05:00.000Z','r1'),subMoved(dr,'sub-r1','chain-r1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'));
 await deliver(subCreated(dr,'sub-r1','chain-r1','PENDING_AUTHORIZATION','2027-02-01T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dr),['chain-r1','sub-r1','CANCELLED','Básico'],'a charged chain whose creation arrives last still takes the card from the abandoned one');
 // An older charged chain that arrives late never replaces a newer one that charged.
 const ds=uid('u-452-newer');
 await deliver(subCreated(ds,'sub-s2','chain-s2','ACTIVE','2027-03-01T00:00:00.000Z',pro),credit(ds,'chain-s2','sub-s2','2027-03-01T00:05:00.000Z','s2'));
 await deliver(historical(subCreated(ds,'sub-s1','chain-s1','CANCELLED','2027-01-01T00:00:00.000Z')),historical(credit(ds,'chain-s1','sub-s1','2027-01-01T00:05:00.000Z','s1')));
 assert.deepEqual(await cardOf(ds),['chain-s2','sub-s2','ACTIVE','Profesional'],'an older charged chain delivered late does not replace a newer charged one');

 // Review of #454. The row was made by a plan_changed before its creation arrived (chain start unknown): an older charged chain delivered late never takes it.
 const dn1=uid('u-452-unknown-start');
 await deliver(pc(dn1,'chain-n1','root-n1','next-n1','2027-03-01T00:06:00.000Z'));
 assert.deepEqual(await cardOf(dn1),['chain-n1','next-n1',null,'Profesional'],'setup: a plan_changed made the row before its creation');
 await deliver(subCreated(dn1,'sub-z1','chain-z1','ACTIVE','2027-01-01T00:00:00.000Z'),credit(dn1,'chain-z1','sub-z1','2027-01-01T00:05:00.000Z','z1'),subMoved(dn1,'sub-z1','chain-z1','ACTIVE','CANCELLED','2027-01-10T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dn1),['chain-n1','next-n1',null,'Profesional'],'a chain whose start is unknown on the card is not replaced by an older charged chain');
 // A takeover by a chain with no readable plan clears the plan instead of leaving the previous chain's plan next to the new chain id.
 const dnp=uid('u-452-noplan');
 await deliver(subCreated(dnp,'sub-k1','chain-k1','ACTIVE','2027-02-01T00:00:00.000Z',pro),credit(dnp,'chain-k1','sub-k1','2027-02-01T00:05:00.000Z','k1'),subMoved(dnp,'sub-k1','chain-k1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'));
 assert.deepEqual(await cardOf(dnp),['chain-k1','sub-k1','CANCELLED','Profesional'],'setup: charged chain with a plan');
 await deliver(subCreated(dnp,'sub-k2','chain-k2','PENDING_AUTHORIZATION','2027-03-01T00:00:00.000Z',null as unknown as Record<string,unknown>),subMoved(dnp,'sub-k2','chain-k2','PENDING_AUTHORIZATION','ACTIVE','2027-03-01T00:05:00.000Z'));
 const noPlan=await client(dnp);
 assert.deepEqual([noPlan?.chainId,noPlan?.subscriptionStatus,noPlan?.planName,noPlan?.planId,noPlan?.listAmountMinor],['chain-k2','ACTIVE',null,null,null],'a takeover without a plan does not keep the old chain plan');
 // The same hold as status_changed: a chain whose current subscription died while its successor is alive does not take the card until the plan_changed adopts the successor.
 // That plan_changed (a successor of ANOTHER chain) is also what takes the card.
 const dh=uid('u-452-hold');
 await deliver(subCreated(dh,'sub-h0','chain-h0','ACTIVE','2027-02-01T00:00:00.000Z'),credit(dh,'chain-h0','sub-h0','2027-02-01T00:05:00.000Z','h0'),subMoved(dh,'sub-h0','chain-h0','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'));
 await deliver(subCreated(dh,'root-h','chain-h','PENDING_AUTHORIZATION','2027-03-01T00:00:00.000Z'),subCreated(dh,'next-h','chain-h','PENDING_AUTHORIZATION','2027-03-02T00:00:00.000Z',pro),
  subMoved(dh,'root-h','chain-h','PENDING_AUTHORIZATION','CANCELLED','2027-03-02T00:05:00.000Z'),credit(dh,'chain-h','root-h','2027-03-01T00:10:00.000Z','h1'));
 assert.deepEqual(await cardOf(dh),['chain-h0','sub-h0','CANCELLED','Básico'],'a chain whose current subscription died with a live successor does not take the card yet');
 await deliver(pc(dh,'chain-h','root-h','next-h','2027-03-02T00:06:00.000Z'));
 assert.deepEqual(await cardOf(dh),['chain-h','next-h','PENDING_AUTHORIZATION','Profesional'],'the plan_changed of another chain, already charged, takes the card with its successor');
 // An attempt arriving on a row without chain (made by a trial) takes it as before (nothing charged); the charged chain that arrives later replaces it and the trial is kept.
 const dt=uid('u-452-trial');
 await deliver(envelope({type:'trial.started',userId:dt,occurredAt:'2027-01-20T00:00:00.000Z',data:{trialId:'t-452',startedAt:'2027-01-20T00:00:00.000Z',endsAt:'2027-02-19T00:00:00.000Z'}}));
 await deliver(subCreated(dt,'sub-t2','chain-t2','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro));
 assert.deepEqual(await cardOf(dt),['chain-t2','sub-t2','PENDING_AUTHORIZATION','Profesional'],'an attempt takes a row with no chain (nothing charged yet)');
 await deliver(subCreated(dt,'sub-t1','chain-t1','ACTIVE','2027-02-01T00:00:00.000Z'),credit(dt,'chain-t1','sub-t1','2027-02-01T00:05:00.000Z','t1'));
 const trialCard=await client(dt);
 assert.deepEqual([trialCard?.chainId,trialCard?.subscriptionStatus,trialCard?.planName,trialCard?.trialStatus],['chain-t1','ACTIVE','Básico','active'],'the charged chain replaces the attempt on the trial row and the trial is kept');
 // Replaying the same events (fresh ids and seqs, same content) changes nothing.
 const replay=(u:string)=>[subCreated(u,'sub-y1','chain-y1','ACTIVE','2027-02-01T00:00:00.000Z'),credit(u,'chain-y1','sub-y1','2027-02-01T00:05:00.000Z','y1'),subMoved(u,'sub-y1','chain-y1','ACTIVE','CANCELLED','2027-02-10T00:00:00.000Z'),
  subCreated(u,'sub-y2','chain-y2','PENDING_AUTHORIZATION','2027-02-20T00:00:00.000Z',pro),subMoved(u,'sub-y2','chain-y2','PENDING_AUTHORIZATION','ABANDONED','2027-02-21T00:00:00.000Z'),
  subCreated(u,'sub-y3','chain-y3','PENDING_AUTHORIZATION','2027-03-01T00:00:00.000Z',pro),subMoved(u,'sub-y3','chain-y3','PENDING_AUTHORIZATION','ACTIVE','2027-03-01T00:10:00.000Z')];
 const dy=uid('u-452-replay');
 await deliver(...replay(dy));
 const firstPass=await cardOf(dy);
 assert.deepEqual(firstPass,['chain-y3','sub-y3','ACTIVE','Profesional'],'setup: the authorized chain is on the card');
 const storedFor=async(u:string)=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM hospeda_events WHERE subject_user_id=${u}`.execute(db)).rows[0].n);
 const unprocessedFor=async(u:string)=>Number((await sql<{n:string}>`SELECT count(*)::text AS n FROM hospeda_events WHERE subject_user_id=${u} AND processed_at IS NULL`.execute(db)).rows[0].n);
 const storedBefore=await storedFor(dy),paymentsBefore=(await db.selectFrom('hospedaPayments').select('creditId').where('userId','=',dy).execute()).length;
 // Fresh ids, seqs and natural keys for the same facts (the credit keeps its creditId): the events are stored and processed again for real.
 await deliver(...replay(dy).map(e=>e.type==='payment.credited'?{...e,naturalKey:e.naturalKey+'-again'}:e));
 assert.equal(await storedFor(dy),storedBefore+7,'the replayed events went through ingestion (stored again)');
 assert.equal(await unprocessedFor(dy),0,'and all of them were processed');
 assert.equal((await db.selectFrom('hospedaPayments').select('creditId').where('userId','=',dy).execute()).length,paymentsBefore,'the replayed credit is not counted twice');
 assert.deepEqual(await cardOf(dy),firstPass,'replaying the same events changes nothing');
 // Re-election: the row is made by a plan_changed (chain start unknown), a newer charged chain is refused, then the creation of the row chain arrives: the newer chain takes the card.
 const de=uid('u-452-reelect');
 await deliver(pc(de,'chain-e1','root-e1','next-e1','2027-03-01T00:06:00.000Z'));
 await deliver(subCreated(de,'sub-e2','chain-e2','ACTIVE','2027-04-01T00:00:00.000Z',pro),credit(de,'chain-e2','sub-e2','2027-04-01T00:05:00.000Z','e2'));
 assert.deepEqual(await cardOf(de),['chain-e1','next-e1',null,'Profesional'],'setup: the newer charged chain is refused while the row chain start is unknown');
 await deliver(historical(subCreated(de,'root-e1','chain-e1','ACTIVE','2027-02-01T00:00:00.000Z')));
 assert.deepEqual(await cardOf(de),['chain-e2','sub-e2','ACTIVE','Profesional'],'once the row chain start is known the newer charged chain takes the card');

 // Succession closed before capture (R→S1), then a live one (S1→S2); the backfill later sends R, S1 and plan_changed R→S1 as historical with a
 // higher seq but an older effectiveAt. The current subscription follows the most recent effectiveAt (the planOccurredAt guard), so it stays S2.
 const sp=uid('u-precapture');
 await deliver(subCreated(sp,'s2-p','root-p','PENDING_AUTHORIZATION','2027-01-10T00:00:00.000Z'),subMoved(sp,'s2-p','root-p','PENDING_AUTHORIZATION','ACTIVE','2027-01-10T00:05:00.000Z'),
  subMoved(sp,'s1-p','root-p','ACTIVE','CANCELLED','2027-01-10T00:06:00.000Z'),subSucceeded(sp,'root-p','s1-p','s2-p','2027-01-10T00:06:00.000Z'));
 assert.deepEqual(await subState(sp),['s2-p','ACTIVE'],'a live succession seen without its root ends on the successor');
 await deliver(historical(subCreated(sp,'root-p','root-p','CANCELLED','2026-01-01T00:00:00.000Z')),historical(subCreated(sp,'s1-p','root-p','CANCELLED','2026-06-01T00:00:00.000Z')),
  historical(subSucceeded(sp,'root-p','root-p','s1-p','2026-06-02T00:00:00.000Z')));
 assert.deepEqual(await subState(sp),['s2-p','ACTIVE'],'a backfilled older succession (higher seq, older effectiveAt) never moves the current subscription back');

 // --- Payments: credited, released, refunded (partial, twice) ---
 const p=uid('u-pay'),credit1=uid('credit-1'),credit2=uid('credit-2');
 const credited=(creditId:string,sequence:number,creditedAt:string)=>envelope({type:'payment.credited',userId:p,occurredAt:creditedAt,naturalKey:`payment.credited:${creditId}`,
  data:{...sampleData['payment.credited'],creditId,sequence,creditedAt,periodStart:creditedAt,plan:planRef({billingCycle:'annual',cycleMonths:12,listAmountMinor:18000000})}});
 const releasedEarly=envelope({type:'payment.released',userId:uid('u-pay-orphan'),data:{...sampleData['payment.released'],creditId:uid('credit-missing')}});
 await deliver(credited(credit1,1,'2027-01-01T12:00:00.000Z'),credited(credit2,2,'2028-01-01T12:00:00.000Z'),releasedEarly);
 assert.equal((await client(p))?.firstPaymentAt?.toISOString(),'2027-01-01T12:00:00.000Z');
 assert.deepEqual([(await payment(credit1)).cycleMonths,(await payment(credit1)).billingCycle,(await payment(credit1)).chargedAmountMinor],[12,'annual','1500000']);
 const orphan=await eventRow(releasedEarly.id);
 assert.ok(!orphan.processedAt&&orphan.processError,'a release of a credit not received yet retries');
 await deliver(envelope({type:'payment.released',userId:p,occurredAt:'2027-01-05T00:00:00.000Z',data:{...sampleData['payment.released'],creditId:credit1,releasedAt:'2027-01-05T00:00:00.000Z'}}));
 assert.deepEqual([(await payment(credit1)).releasedAt?.toISOString(),(await payment(credit1)).releaseReason],['2027-01-05T00:00:00.000Z','refund']);
 assert.equal((await client(p))?.firstPaymentAt?.toISOString(),'2028-01-01T12:00:00.000Z','released credits do not count as first payment');
 const refund=(amountMinor:number)=>envelope({type:'payment.refunded',userId:p,data:{...sampleData['payment.refunded'],creditId:credit2,refundId:uid('refund')+amountMinor,amountMinor}});
 const refundA=refund(400000);
 await deliver(refundA,refund(100000));
 assert.equal((await payment(credit2)).refundedAmountMinor,'500000','two partial refunds of the same payment add up');
 assert.equal((await payment(credit2)).releasedAt,null);
 expectStatus(await reprocess({eventId:refundA.id}),409,'a processed refund is never applied twice');
 // Regression (staging backfill smoke): a live refund and release of a pre-capture credit arrive first and wait for it; the backfill then sends
 // the credit as historical with a HIGHER seq. The historical credit must not queue behind the stuck live events of its subject (deadlock),
 // and it gives them fresh attempts even when the refund had already given up.
 const q=uid('u-precap'),creditQ=uid('credit-precap');
 const liveRefund=envelope({type:'payment.refunded',userId:q,occurredAt:'2027-02-01T00:00:00.000Z',data:{...sampleData['payment.refunded'],creditId:creditQ,refundId:uid('refund-precap'),amountMinor:300000}});
 const liveRelease=envelope({type:'payment.released',userId:q,occurredAt:'2027-02-01T00:00:01.000Z',data:{...sampleData['payment.released'],creditId:creditQ,releasedAt:'2027-02-01T00:00:01.000Z'}});
 await deliver(liveRefund,liveRelease);
 assert.ok(!(await eventRow(liveRefund.id)).processedAt&&!(await eventRow(liveRelease.id)).processedAt,'refund and release of a missing credit wait');
 await db.updateTable('hospedaEvents').set({attempts:HOSPEDA_MAX_ATTEMPTS,nextAttemptAt:null}).where('eventId','=',liveRefund.id).execute();
 const historicalCredit={...envelope({type:'payment.credited',userId:q,occurredAt:'2027-01-01T12:00:00.000Z',naturalKey:`payment.credited:${creditQ}`,
  data:{...sampleData['payment.credited'],creditId:creditQ,creditedAt:'2027-01-01T12:00:00.000Z',periodStart:'2027-01-01T12:00:00.000Z'}}),historical:true};
 await deliver(historicalCredit);
 assert.ok((await eventRow(historicalCredit.id)).processedAt,'a historical credit does not wait behind stuck live events of its subject');
 assert.ok((await eventRow(liveRefund.id)).processedAt&&(await eventRow(liveRelease.id)).processedAt,'the credit unblocks the refund (even after it gave up) and the release');
 assert.deepEqual([(await payment(creditQ)).refundedAmountMinor,(await payment(creditQ)).releasedAt?.toISOString()],['300000','2027-02-01T00:00:01.000Z']);
 // A live event still waits for an earlier historical one of its subject.
 const r=uid('u-histfirst'),creditR=uid('credit-histfirst');
 const stuckHistorical={...envelope({type:'payment.credited',userId:r,naturalKey:`payment.credited:${creditR}`,data:{...sampleData['payment.credited'],creditId:creditR}}),historical:true};
 const liveAfter=envelope({type:'trial.started',userId:r});
 for(const event of [stuckHistorical,liveAfter])await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'});
 await db.updateTable('hospedaEvents').set({attempts:1,processError:'simulated failure',nextAttemptAt:sql`now()+interval '1 hour'`}).where('eventId','=',stuckHistorical.id).execute();
 await kickHospedaProcessor();
 assert.equal((await eventRow(liveAfter.id)).processedAt,null,'a live event waits for an earlier historical event of its subject');
 await db.updateTable('hospedaEvents').set({nextAttemptAt:null}).where('eventId','=',stuckHistorical.id).execute();
 await kickHospedaProcessor();
 assert.ok((await eventRow(liveAfter.id)).processedAt);
 // A pending live account.closed keeps blocking historical user events: backfilled personal data is never projected for a closed account.
 const closingUser=uid('u-closing-hist');
 const closing=envelope({type:'account.closed',userId:closingUser});
 const backfilledUser={...envelope({type:'user.created',userId:closingUser,data:{...sampleData['user.created'],userId:closingUser}}),historical:true};
 for(const event of [closing,backfilledUser])await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'});
 await db.updateTable('hospedaEvents').set({attempts:HOSPEDA_MAX_ATTEMPTS,processError:'simulated failure'}).where('eventId','=',closing.id).execute();
 await kickHospedaProcessor();
 assert.equal((await eventRow(backfilledUser.id)).processedAt,null,'a historical user event waits behind a pending live account.closed');
 assert.equal(await db.selectFrom('hospedaUsers').select('userId').where('userId','=',closingUser).executeTakeFirst(),undefined);
 await db.updateTable('hospedaEvents').set({processedAt:sql`now()`,skippedAt:sql`now()`,skipReason:'test cleanup'}).where('eventId','in',[closing.id,backfilledUser.id]).execute();

 // --- account.closed pseudonymises users, listings, link candidates, cancellation reasons and raw personal events ---
 const z=uid('u-closed'),listingId=uid('listing');
 const created=envelope({type:'user.created',userId:z,data:{...sampleData['user.created'],userId:z}});
 const listing=envelope({type:'listing.created',userId:z,data:{...sampleData['listing.created'],listingId,ownerUserId:z}});
 const trialZ=envelope({type:'trial.started',userId:z});
 const subZ=envelope({type:'subscription.created',userId:z,occurredAt:'2027-01-02T00:00:00.000Z',data:{...sampleData['subscription.created'],subscriptionId:'sub-z',chainId:'chain-z'}});
 const cancelZ=envelope({type:'subscription.status_changed',userId:z,occurredAt:'2027-01-03T00:00:00.000Z',data:{subscriptionId:'sub-z',chainId:'chain-z',from:'ACTIVE',to:'CANCELLED',cancellationReason:'Me mudo a Córdoba',serviceEndsAt:null}});
 await deliver(created,listing,trialZ,subZ,cancelZ);
 assert.equal((await client(z))?.cancellationReason,'Me mudo a Córdoba');
 // Regression: a listing event still pending (in backoff) when the account closes must process afterwards and not block its subject.
 const pendingListing=envelope({type:'listing.status_changed',userId:z,occurredAt:'2027-01-20T00:00:00.000Z',data:{...sampleData['listing.status_changed'],listingId,ownerUserId:z,status:'PUBLISHED',previousStatus:'DRAFT'}});
 const behind=envelope({type:'trial.extended',userId:z,occurredAt:'2027-01-21T00:00:00.000Z'});
 for(const event of [pendingListing,behind])await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'});
 await db.updateTable('hospedaEvents').set({attempts:1,processError:'simulated failure',nextAttemptAt:sql`now()+interval '1 hour'`}).where('eventId','=',pendingListing.id).execute();
 // trial.started already created the suggested link (phase 1b); give it a stored candidate to pseudonymise.
 await db.insertInto('hospedaLinks').values({userId:z,vertical:'accommodation',candidates:sql`'[{"accountId":"1","score":90,"reasons":["phone"]}]'::jsonb`})
  .onConflict(oc=>oc.columns(['userId','vertical']).doUpdateSet({candidates:sql`'[{"accountId":"1","score":90,"reasons":["phone"]}]'::jsonb`})).execute();
 await deliver(envelope({type:'account.closed',userId:z,occurredAt:'2027-02-01T00:00:00.000Z',data:{userId:z}}));
 const closedUser=await db.selectFrom('hospedaUsers').selectAll().where('userId','=',z).executeTakeFirstOrThrow();
 assert.deepEqual([closedUser.closed,closedUser.email,closedUser.displayName,closedUser.mobilePhone,closedUser.city],[true,null,null,null,null]);
 let closedListing=await db.selectFrom('hospedaListings').selectAll().where('listingId','=',listingId).executeTakeFirstOrThrow();
 assert.deepEqual([closedListing.name,closedListing.email,closedListing.phone,closedListing.publicUrl,closedListing.status],[null,null,null,null,'DRAFT']);
 assert.deepEqual((await db.selectFrom('hospedaLinks').select('candidates').where('userId','=',z).executeTakeFirstOrThrow()).candidates,[]);
 assert.equal((await client(z))?.cancellationReason,null,'cancellation reason is free text: removed');
 assert.ok(!('cancellationReason' in ((await eventRow(cancelZ.id)).data as object)),'and removed from the stored event');
 assert.deepEqual((await eventRow(created.id)).data,{pseudonymised:true,userId:z,createdAt:sampleData['user.created'].createdAt},'user event keeps ids and dates only');
 assert.deepEqual((await eventRow(listing.id)).data,{pseudonymised:true,listingId,vertical:'accommodation',ownerUserId:z,status:'DRAFT',previousStatus:null},'listing event keeps ids and statuses only');
 assert.notDeepEqual((await eventRow(trialZ.id)).data,{pseudonymised:true},'non-personal events keep their data');
 assert.equal((await eventRow(pendingListing.id)).processedAt,null,'still in backoff');
 assert.equal((await eventRow(behind.id)).processedAt,null,'its subject waits');
 await db.updateTable('hospedaEvents').set({nextAttemptAt:null}).where('eventId','=',pendingListing.id).execute();
 await kickHospedaProcessor();
 const retried=await eventRow(pendingListing.id);
 assert.ok(retried.processedAt&&!retried.processError,'the pseudonymised pending listing event processes');
 assert.ok((await eventRow(behind.id)).processedAt,'and the subject is not blocked');
 closedListing=await db.selectFrom('hospedaListings').selectAll().where('listingId','=',listingId).executeTakeFirstOrThrow();
 assert.deepEqual([closedListing.status,closedListing.previousStatus,closedListing.name,closedListing.email],['PUBLISHED','DRAFT',null,null],'status still follows; personal fields stay blank');
 const late=envelope({type:'user.updated',userId:z,occurredAt:'2027-03-01T00:00:00.000Z',data:{...sampleData['user.updated'],userId:z}});
 const lateListing=envelope({type:'listing.status_changed',userId:z,occurredAt:'2027-03-02T00:00:00.000Z',data:{...sampleData['listing.status_changed'],listingId,ownerUserId:z,name:'Nombre nuevo',email:'x@example.com',status:'ARCHIVED',previousStatus:'PUBLISHED'}});
 const lateFuture=envelope({type:'user.updated',version:2,userId:z,occurredAt:'2027-03-03T00:00:00.000Z',data:{userId:z,email:'v2@example.com'}});
 await deliver(late,lateListing,lateFuture);
 assert.equal((await db.selectFrom('hospedaUsers').select('email').where('userId','=',z).executeTakeFirstOrThrow()).email,null,'a closed account never gets personal data back');
 assert.deepEqual((await eventRow(late.id)).data,{pseudonymised:true,userId:z,createdAt:sampleData['user.updated'].createdAt});
 closedListing=await db.selectFrom('hospedaListings').selectAll().where('listingId','=',listingId).executeTakeFirstOrThrow();
 assert.deepEqual([closedListing.status,closedListing.name,closedListing.email],['ARCHIVED',null,null],'post-closure status change updates the status only');
 assert.ok(!('name' in ((await eventRow(lateListing.id)).data as object)));
 assert.deepEqual([(await eventRow(lateFuture.id)).data,!!(await eventRow(lateFuture.id)).processedAt],[{pseudonymised:true},true],'unknown-version personal event of a closed account is blanked');

 // --- Pull: window, pages, dedupe, cursor and errors ---
 process.env.HOSPEDA_API_URL='https://hospeda.example.test/';process.env.HOSPEDA_INTEGRATION_KEY='pull-test-key';
 const base=nextSeq()+1000;
 await db.updateTable('hospedaSyncState').set({lastSeq:base,lastError:null}).where('id','=',true).execute();
 const pulledA=envelope({type:'user.created',seq:base+1,userId:uid('u-pull'),data:{...sampleData['user.created'],userId:uid('u-pull')}});
 const pulledB=envelope({type:'trial.started',seq:base+2,userId:uid('u-pull')});
 const requests:{url:string;key:string|null;agent:string|null}[]=[];
 const pages=[{events:[first,pulledA],nextAfter:base+1,hasMore:true},{events:[pulledB,{broken:true}],nextAfter:base+2,hasMore:false}];
 const fakeFetch=(async(input:string|URL|Request,init?:RequestInit)=>{
  requests.push({url:String(input),key:new Headers(init?.headers).get('x-hospeda-integration-key'),agent:new Headers(init?.headers).get('user-agent')});
  return Response.json(pages[requests.length-1]);
 }) as typeof fetch;
 const pulled=await pullHospedaEvents({fetchImpl:fakeFetch});
 assert.deepEqual(pulled,{ok:true,fetched:4,inserted:2,invalid:1,lastSeq:base+2});
 assert.deepEqual(requests,[
  {url:`https://hospeda.example.test/api/v1/integrations/events?after=${base-500}&limit=500`,key:'pull-test-key',agent:'HospedaCRM/1.0 (+https://crm.hospeda.com.ar)'},
  {url:`https://hospeda.example.test/api/v1/integrations/events?after=${base+1}&limit=500`,key:'pull-test-key',agent:'HospedaCRM/1.0 (+https://crm.hospeda.com.ar)'},
 ],'reads from last_seq - 500 and pages with nextAfter');
 assert.equal((await eventRow(pulledA.id)).receivedVia,'pull');
 assert.equal((await eventRow(first.id)).receivedVia,'push','an event received by push is not duplicated by the pull');
 let state=await db.selectFrom('hospedaSyncState').selectAll().executeTakeFirstOrThrow();
 assert.deepEqual([state.lastSeq,!!state.lastSuccessAt,state.lastError],[String(base+2),true,'1 eventos del feed con sobre inválido (ignorados)']);
 await kickHospedaProcessor();
 assert.equal((await client(uid('u-pull')))?.trialStatus,'active','pulled events are processed');
 const failedPull=await pullHospedaEvents({fetchImpl:(async()=>new Response('no',{status:401})) as typeof fetch});
 assert.deepEqual(failedPull,{ok:false,error:'El feed de Hospeda respondió 401'});
 state=await db.selectFrom('hospedaSyncState').selectAll().executeTakeFirstOrThrow();
 assert.deepEqual([state.lastSeq,state.lastError],[String(base+2),'El feed de Hospeda respondió 401'],'a failure keeps the cursor and records the error');
 assert.deepEqual(await pullHospedaEvents({fetchImpl:(async()=>new Response('<html>',{status:200})) as typeof fetch}),{ok:false,error:'El feed de Hospeda devolvió JSON inválido'});
 delete process.env.HOSPEDA_API_URL;
 assert.equal(await pullHospedaEvents({fetchImpl:fakeFetch}),null,'pull is off without HOSPEDA_API_URL');

 console.log('hospeda integration tests passed');
}finally{
 for(const [k,v] of Object.entries(savedEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 await finish();
}
