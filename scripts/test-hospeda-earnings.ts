import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {decidePOST,pendingGET} from '../src/endpoints/admin_hospeda_links';
import type {DecideOutput,PendingOutput} from '../src/endpoints/admin_hospeda_links.schema';
import {listGET as decisionsGET,decidePOST as decisionPOST} from '../src/endpoints/admin_hospeda_decisions';
import type {DecideDecisionOutput,DecisionsOutput} from '../src/endpoints/admin_hospeda_decisions.schema';
import {handle as adminEarningsGET,recalculatePOST} from '../src/endpoints/admin_hospeda_earnings';
import type {AdminEarningsOutput,RecalculateOutput} from '../src/endpoints/admin_hospeda_earnings.schema';
import {handle as mineGET} from '../src/endpoints/earnings_mine';
import type {MineOutput} from '../src/endpoints/earnings_mine.schema';
import {kickHospedaProcessor,lockHospedaProcessor,runDailyEarningsSweep,storeHospedaEvent} from '../src/helpers/hospedaProcessor';
import {hospedaEnvelopeSchema} from '../src/helpers/hospedaContract';
import {reconcileClientEarnings} from '../src/helpers/earningsLedger';
import {addMonths,argentinaMonth} from '../src/helpers/earningsReal';
import {argentinaInstant} from '../src/helpers/workDates';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError,type TestUser} from './spec111TestKit';
import {envelope,planRef} from './lib/hospedaFixtures';

/**
 * Spec 113 phase 2a: real earnings end to end. Synthetic events go through the processor into the ledger (`seller_earnings`); link
 * decisions, refund / complement / upgrade decisions and re-attributions add only compensating rows. Dates are relative to the current
 * Argentina month so «timely» and «retroactive» are both exercised.
 */
const M0=argentinaMonth(new Date());
const month=(offset:number)=>addMonths({month:M0,months:offset});
/** Day 2 of the month at Argentina noon (today is never before day 2 of the current month in a meaningful way for the ledger). */
const at=(offset:number)=>argentinaInstant(`${month(offset)}-02T12:00`).toISOString();
process.env.HOSPEDA_EARNINGS_START_DATE=`${month(-12)}-01`;

const uid=(tag:string)=>`${tag}-${stamp}`;
type Envelope=ReturnType<typeof envelope>;
async function deliver(...events:Envelope[]) {
 for(const event of events)assert.ok(await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'}),`event ${event.type} seq ${event.seq} was stored, not dropped as a duplicate`);
 await kickHospedaProcessor();
 const failed=await db.selectFrom('hospedaEvents').select(['type','processError']).where('eventId','in',events.map(e=>e.id)).where('processedAt','is',null).execute();
 assert.deepEqual(failed,[],'every delivered event processes');
}
type CreditOptions={seq:number;offset:number;cycle?:number;monthly?:number;charged?:number;sub?:string;chain?:string;cls?:'PRINCIPAL'|'COMPLEMENTO';historical?:boolean;vertical?:string};
/** A credited period; amounts in pesos. Returns the envelope and its creditId. */
function credit(userId:string,{seq,offset,cycle=1,monthly=18000,charged,sub=`sub-${userId}`,chain=`chain-${userId}`,cls='PRINCIPAL',historical=false,vertical='accommodation'}:CreditOptions) {
 const creditId=uid(`cr-${userId}-${cls}-${seq}-${offset}`);
 const plan=cls==='PRINCIPAL'?planRef({vertical,cycleMonths:cycle,billingCycle:cycle===1?'monthly':`${cycle}m`,listAmountMinor:monthly*cycle*100,monthlyListAmountMinor:monthly*100}):null;
 return {creditId,event:envelope({type:'payment.credited',userId,vertical,historical,occurredAt:at(offset),naturalKey:`payment.credited:${creditId}`,
  data:{creditId,paymentId:`pay-${creditId}`,manualPaymentId:null,source:'card',subscriptionId:sub,chainId:chain,subscriptionClass:cls,sequence:seq,kind:'period',
   periodStart:at(offset),periodEnd:at(offset+cycle),creditedAt:at(offset),plan,addonInstanceId:cls==='COMPLEMENTO'?`ai-${chain}`:null,chargedAmountMinor:(charged??monthly*cycle)*100,currency:'ARS'}})};
}
const recalculate=(user:TestUser)=>call<RecalculateOutput&ApiError>(recalculatePOST,{user,path:'/_api/admin/hospeda/earnings/recalculate',body:{}});
const refunded=(userId:string,{creditId,refundId,amount,partial,offset,seq=1}:{creditId:string;refundId:string;amount:number;partial:boolean;offset:number;seq?:number})=>
 envelope({type:'payment.refunded',userId,occurredAt:at(offset),data:{creditId,paymentId:null,manualPaymentId:null,refundId,subscriptionId:`sub-${userId}`,chainId:`chain-${userId}`,sequence:seq,
  kind:'refund',amountMinor:amount*100,partial,executedAt:at(offset),currency:'ARS'}});
const trialStarted=(userId:string)=>envelope({type:'trial.started',userId,occurredAt:at(-1),data:{trialId:`t-${userId}`,startedAt:at(-1),endsAt:at(0)}});

const link=(userId:string)=>db.selectFrom('hospedaLinks').selectAll().where('userId','=',userId).where('vertical','=','accommodation').executeTakeFirstOrThrow();
const confirm=async(userId:string,body:Record<string,unknown>,user:TestUser)=>{const l=await link(userId);return call<DecideOutput&ApiError>(decidePOST,{user,path:`/_api/admin/hospeda/links/${l.id}/decide`,body:{action:'confirm',expectedVersion:l.version,...body}});};
type Ledger={sellerEmail:string;concept:string;amount:number;earnedMonth:string;sourceKey:string;retroactive:boolean;batchMonth:string|null};
const ledger=async(where:{userId?:string;sellerEmail?:string;concept?:string})=>(await db.selectFrom('sellerEarnings').select(['sellerEmail','concept','amount','earnedMonth','sourceKey','retroactive','batchMonth'])
 .$if(!!where.userId,q=>q.where('userId','=',where.userId!)).$if(!!where.sellerEmail,q=>q.where('sellerEmail','=',where.sellerEmail!)).$if(!!where.concept,q=>q.where('concept','=',where.concept as 'quantity'))
 .orderBy('id').execute()) as Ledger[];
const net=(rows:readonly Ledger[])=>rows.reduce((sum,r)=>sum+r.amount,0);
const view=(rows:readonly Ledger[])=>rows.map(r=>[r.sellerEmail.split('-')[0],r.concept,r.amount,r.earnedMonth,r.retroactive]);
const decisions=(user:TestUser)=>call<DecisionsOutput&ApiError>(decisionsGET,{user,path:'/_api/admin/hospeda/decisions'});
const decide=(user:TestUser,id:string,decision:boolean)=>call<DecideDecisionOutput&ApiError>(decisionPOST,{user,path:`/_api/admin/hospeda/decisions/${id}`,body:{decision}});
/** Links a client (a payment or trial already created its suggestion) to a new business of the seller. */
async function linkTo(userId:string,seller:TestUser,admin:TestUser,extra:Record<string,unknown>={}) {
 const accountId=await makeAccount({nombre:`Cliente ${userId}`,assignedUserEmail:seller.email,status:'contacted'});
 expectStatus(await confirm(userId,{business:{kind:'existing',accountId},attribution:'seller',sellerEmail:seller.email,...extra},admin),200,`confirm ${userId}`);
 return accountId;
}

try{
 const admin=await makeUser({role:'admin',tag:'he-admin'}),ana=await makeUser({role:'user',tag:'he-ana'}),bea=await makeUser({role:'user',tag:'he-bea'}),carla=await makeUser({role:'user',tag:'he-carla'});

 // --- A. Timely live payment: payment 1 in its month, not retroactive; reprocessing never duplicates ---
 const uA=uid('ua');
 await deliver(trialStarted(uA));
 const accountA=await linkTo(uA,ana,admin);
 assert.deepEqual(await ledger({userId:uA}),[],'a trial earns nothing');
 const a1=credit(uA,{seq:1,offset:0});
 await deliver(a1.event);
 assert.deepEqual(view(await ledger({userId:uA})),[['he','payment1',9000,M0,false]]);
 await sql`UPDATE hospeda_events SET processed_at=NULL WHERE event_id=${a1.event.id}::uuid`.execute(db);
 await kickHospedaProcessor();
 assert.equal((await ledger({userId:uA})).length,1,'reprocessing the same event adds nothing');
 assert.equal(await db.transaction().execute(async trx=>{await lockHospedaProcessor(trx);return (await reconcileClientEarnings(trx,{userId:uA,vertical:'accommodation'})).inserted;}),0,'reconciling again adds nothing');

 // --- Start date unset: nothing is generated nor corrected ---
 const savedStart=process.env.HOSPEDA_EARNINGS_START_DATE;
 delete process.env.HOSPEDA_EARNINGS_START_DATE;
 const a2=credit(uA,{seq:2,offset:0});
 await deliver(a2.event);
 assert.equal((await ledger({userId:uA})).length,1,'without HOSPEDA_EARNINGS_START_DATE nothing is generated');
 process.env.HOSPEDA_EARNINGS_START_DATE=savedStart;
 await db.transaction().execute(async trx=>{await lockHospedaProcessor(trx);await reconcileClientEarnings(trx,{userId:uA,vertical:'accommodation'});});
 assert.deepEqual(view(await ledger({userId:uA})).map(r=>r[1]),['payment1','payment2'],'switched on again, the next reconciliation catches up');

 // --- B. Historical payments, late confirmation: retroactive rows in the current month (earnings are bookkeeping, they follow historical events) ---
 const uB=uid('ub');
 const bCredits=[1,2,3,4,5,6].map(seq=>credit(uB,{seq,offset:seq-6,historical:true}));
 await deliver(...bCredits.map(c=>c.event));
 assert.deepEqual(await ledger({userId:uB}),[],'nothing before the link is confirmed');
 const accountB=await linkTo(uB,ana,admin,{fichaCompleta:true});
 assert.deepEqual(view(await ledger({userId:uB})).sort(),[['he','continuity',5400,M0,false],['he','ficha',18000,M0,true],['he','payment1',9000,M0,true],['he','payment2',9000,M0,true]].sort());
 assert.ok((await ledger({userId:uB})).every(r=>r.batchMonth===month(-5)),'rows carry the batch of payment 1');

 // --- C. Quantity bonus: 10 clients with payment 1 in the same month → tier 10, paid in batch + 2 ---
 const batch=month(-2);
 const quantityClients:string[]=[];
 const qCredits=new Map<string,string>();
 for(let i=0;i<10;i++){
  const u=uid(`uq${i}`);quantityClients.push(u);
  const c=credit(u,{seq:1,offset:-2});qCredits.set(u,c.creditId);
  await deliver(c.event);
  await linkTo(u,ana,admin);
 }
 const anaQuantity=()=>ledger({sellerEmail:ana.email,concept:'quantity'});
 assert.deepEqual((await anaQuantity()).filter(r=>r.batchMonth===batch).map(r=>[r.amount,r.earnedMonth,r.sourceKey]),[[50000,month(0),`quantity:u${ana.id}:${batch}:10`]],'tier 10 when the 10th client is confirmed (stable seller key, not the email)');

 // --- D. Refund decisions: partial → proportional clawback when the admin says yes; nothing until she decides ---
 const refundA=refunded(uA,{creditId:a1.creditId,refundId:uid('r-a'),amount:6000,partial:true,offset:0});
 await deliver(refundA);
 assert.ok(!(await ledger({userId:uA})).some(r=>r.concept==='clawback'),'a refund discounts nothing by itself');
 expectStatus(await decisions(ana),403,'a seller cannot list decisions');
 let pending=expectStatus(await decisions(admin),200,'decisions').pending.find(i=>i.id===refundA.id);
 assert.ok(pending,'the refund of an earning payment waits in «Para decidir»');
 assert.deepEqual([pending.kind,pending.question,pending.account?.id,pending.seller?.email],['refund','¿Descontar al vendedor?',accountA,ana.email]);
 assert.match(pending.detail,/^Devolución parcial de \$\s6\.000 del pago 1$/);
 assert.ok(expectStatus(await call<PendingOutput&ApiError>(pendingGET,{user:admin,path:'/_api/admin/hospeda/pending'}),200,'pending').decisions>=1,'the counter includes it');
 expectStatus(await decide(ana,refundA.id,true),403,'a seller cannot decide');
 expectStatus(await decide(admin,'00000000-0000-4000-8000-000000000000',true),404,'unknown event');
 const yes=expectStatus(await decide(admin,refundA.id,true),200,'discount yes');
 assert.deepEqual([yes.item.decision,yes.inserted],[true,1]);
 assert.deepEqual(view((await ledger({userId:uA})).filter(r=>r.concept==='clawback')),[['he','clawback',-3000,M0,false]]);
 assert.equal(expectStatus(await decide(admin,refundA.id,true),200,'same decision again').inserted,0,'deciding the same again adds nothing');
 expectStatus(await decide(admin,refundA.id,false),200,'discount no');
 assert.deepEqual((await ledger({userId:uA})).filter(r=>r.concept==='clawback').map(r=>[r.amount,r.sourceKey.endsWith('#1')]),[[-3000,false],[3000,true]],'changing to no compensates');
 // A refund of a payment that generated nothing (payment 3) never shows up.
 const a3=credit(uA,{seq:3,offset:0});
 const refundA3=refunded(uA,{creditId:a3.creditId,refundId:uid('r-a3'),amount:18000,partial:false,offset:0,seq:3});
 await deliver(a3.event,refundA3);
 assert.ok(!expectStatus(await decisions(admin),200,'decisions').pending.some(i=>i.id===refundA3.id),'a payment without earnings is not decided');
 expectStatus(await decide(admin,refundA3.id,true),409,'and cannot be decided');

 // Full refund of payment 1 of a batch client: the client leaves the earnings and the batch drops below tier 10.
 const uq0=quantityClients[0]!;
 const fullRefund=refunded(uq0,{creditId:qCredits.get(uq0)!,refundId:uid('r-q0'),amount:18000,partial:false,offset:0});
 await deliver(fullRefund);
 expectStatus(await decide(admin,fullRefund.id,true),200,'discount the full refund');
 assert.equal(net(await ledger({userId:uq0})),0,'every row of the client is compensated');
 assert.deepEqual((await anaQuantity()).filter(r=>r.batchMonth===batch).map(r=>r.amount),[50000,-50000],'the batch drops below tier 10');
 expectStatus(await decide(admin,fullRefund.id,false),200,'undo the discount');
 assert.equal(net((await anaQuantity()).filter(r=>r.batchMonth===batch)),50000,'back to tier 10');
 assert.equal(net(await ledger({userId:uq0})),9000);

 // --- E. Complement and upgrade: paid only when the admin says the seller caused them, in the month of their first payment ---
 const addonChain=uid('addon-a');
 const complement=envelope({type:'subscription.created',userId:uA,occurredAt:at(0),data:{subscriptionId:addonChain,class:'COMPLEMENTO',chainId:addonChain,succeedsSubscriptionId:null,plan:null,
  addon:{addonId:'addon-1',slug:'destacado',name:'Destacado',chargeKind:'PERIODICO',cycle:'monthly',priceMinor:1000000},paymentMethod:'CARD',status:'ACTIVE'}});
 await deliver(complement,credit(uA,{seq:1,offset:0,cls:'COMPLEMENTO',chain:addonChain,sub:addonChain,charged:10000}).event);
 pending=expectStatus(await decisions(admin),200,'decisions').pending.find(i=>i.id===complement.id);
 assert.deepEqual([pending?.kind,pending?.question,pending?.detail],['complement','¿Lo provocó el vendedor?','Complemento Destacado']);
 assert.ok(!(await ledger({userId:uA})).some(r=>r.concept==='complement'),'nothing before the decision');
 expectStatus(await decide(admin,complement.id,true),200,'complement caused by the seller');
 assert.deepEqual(view((await ledger({userId:uA})).filter(r=>r.concept==='complement')),[['he','complement',10000,M0,false]]);
 const proSub=uid('sub-pro');
 const upgrade=envelope({type:'subscription.plan_changed',userId:uA,occurredAt:at(0),data:{chainId:`chain-${uA}`,direction:'upgrade',fromSubscriptionId:`sub-${uA}`,toSubscriptionId:proSub,
  from:planRef(),to:planRef({planId:'plan-pro',planSlug:'professional',planName:'Profesional',planVersionId:'pv-pro-1',listAmountMinor:3500000,monthlyListAmountMinor:3500000}),effectiveAt:at(0)}});
 await deliver(upgrade);
 expectStatus(await decide(admin,upgrade.id,true),200,'upgrade caused by the seller');
 assert.ok(!(await ledger({userId:uA})).some(r=>r.concept==='upgrade'),'no upgrade row until the new plan is paid');
 await deliver(credit(uA,{seq:4,offset:0,sub:proSub,monthly:35000}).event);
 assert.deepEqual(view((await ledger({userId:uA})).filter(r=>r.concept==='upgrade')),[['he','upgrade',35000,M0,false]]);

 // --- F. Re-attribution: compensating rows for the old seller, the facts for the new one, both batches recalculated ---
 const moved=quantityClients[9]!;
 const movedBefore=await ledger({userId:moved});
 assert.deepEqual(movedBefore.map(r=>[r.sellerEmail,r.amount]),[[ana.email,9000]]);
 expectStatus(await confirm(moved,{attribution:'seller',sellerEmail:bea.email},admin),200,'re-attribute to bea');
 const movedAfter=await ledger({userId:moved});
 assert.deepEqual(movedAfter.map(r=>[r.sellerEmail,r.concept,r.amount,r.retroactive]),[[ana.email,'payment1',9000,true],[ana.email,'payment1',-9000,true],[bea.email,'payment1',9000,true]]);
 assert.equal(net((await anaQuantity()).filter(r=>r.batchMonth===batch)),0,'ana\'s batch drops to 9 clients');
 assert.deepEqual(await ledger({sellerEmail:bea.email,concept:'quantity'}),[],'bea\'s batch has 1 client: no bonus');
 expectStatus(await confirm(moved,{attribution:'seller',sellerEmail:bea.email},admin),200,'same attribution again');
 assert.equal((await ledger({userId:moved})).length,3,'a correction that changes nothing adds nothing');
 // A client with a fee of 0 has no rows but counts in its batch: moving it away must still recalculate the old seller's batch.
 const free=uid('uq-free');
 await deliver(credit(free,{seq:1,offset:-2,monthly:0}).event);
 await linkTo(free,ana,admin);
 assert.deepEqual(await ledger({userId:free}),[],'a fee of 0 generates no client rows');
 assert.equal(net((await anaQuantity()).filter(r=>r.batchMonth===batch)),50000,'but the client counts: ana\'s batch is back at 10');
 expectStatus(await confirm(free,{attribution:'seller',sellerEmail:bea.email},admin),200,'move the free client to bea');
 assert.equal(net((await anaQuantity()).filter(r=>r.batchMonth===batch)),0,'the previous seller\'s batch is recalculated without rows of the client');

 // --- G. «Mis ganancias»: only the signed-in seller's rows; admin summary totals match the ledger ---
 const mine=expectStatus(await call<MineOutput&ApiError>(mineGET,{user:ana,path:'/_api/earnings/mine'}),200,'ana mine');
 const current=mine.months.find(m=>m.month===M0);
 const anaM0=net((await ledger({sellerEmail:ana.email})).filter(r=>r.earnedMonth===M0));
 assert.equal(current?.total,anaM0,'the month total matches the ledger');
 assert.ok(current?.rows.some(r=>r.account?.id===accountB&&r.account.code===`H${accountB}`&&r.concept==='ficha'&&r.retroactive),'rows name the business and mark retroactive ones');
 assert.ok(!current?.rows.some(r=>r.account?.name===`Cliente ${moved}`),'a moved client whose rows cancel out in the month does not show');
 const batchInfo=mine.batches.find(b=>b.batchMonth===batch);
 assert.deepEqual([batchInfo?.clients,batchInfo?.tier,batchInfo?.nextTier?.clients,batchInfo?.payMonth],[9,null,10,month(0)],'batch progress: 9 clients, next tier at 10');
 const beaMine=expectStatus(await call<MineOutput&ApiError>(mineGET,{user:bea,path:'/_api/earnings/mine'}),200,'bea mine');
 assert.equal(beaMine.months.find(m=>m.month===M0)?.total,9000,'bea sees only her own');
 const carlaMine=expectStatus(await call<MineOutput&ApiError>(mineGET,{user:carla,path:'/_api/earnings/mine'}),200,'carla mine');
 assert.deepEqual(carlaMine.months,[],'a seller without sales sees nothing');
 expectStatus(await call(mineGET,{user:carla,path:'/_api/earnings/mine',query:{seller:ana.email}}),400,'no parameter can ask for another seller');
 expectStatus(await call(mineGET,{user:ana,path:'/_api/earnings/mine',query:{from:month(0),to:month(-1)}}),400,'bad range');
 expectStatus(await call(adminEarningsGET,{user:ana,path:'/_api/admin/hospeda/earnings'}),403,'a seller cannot see the admin summary');
 const summary=expectStatus(await call<AdminEarningsOutput&ApiError>(adminEarningsGET,{user:admin,path:'/_api/admin/hospeda/earnings',query:{month:M0}}),200,'admin summary');
 const anaSummary=summary.sellers.find(s=>s.email===ana.email),beaSummary=summary.sellers.find(s=>s.email===bea.email);
 assert.deepEqual([anaSummary?.total,beaSummary?.total],[anaM0,9000],'admin totals match the ledger');
 assert.equal(anaSummary?.rows.reduce((sum,r)=>sum+r.amount,0),anaM0,'drill-down rows add up');
 const dbTotal=(await sql<{n:number}>`SELECT coalesce(sum(amount),0)::int AS n FROM seller_earnings WHERE earned_month=${M0}`.execute(db)).rows[0]!.n;
 assert.equal(summary.total,dbTotal);

 // --- P13: a client back on a new chain after cancelling waits for «¿La vuelta la provocó el vendedor?» ---
 const uR=uid('ur');
 await deliver(...[1,2].map(seq=>credit(uR,{seq,offset:seq-6}).event));
 await linkTo(uR,carla,admin);
 const newChain=uid('chain-back');
 // Created before the start date on purpose: the decision depends on the chain's first credit, not on this event's date.
 const back=envelope({type:'subscription.created',userId:uR,occurredAt:at(-13),data:{subscriptionId:newChain,class:'PRINCIPAL',chainId:newChain,succeedsSubscriptionId:null,plan:planRef(),addon:null,paymentMethod:'CARD',status:'ACTIVE'}});
 await deliver(back,credit(uR,{seq:1,offset:-1,chain:newChain,sub:newChain}).event,credit(uR,{seq:2,offset:0,chain:newChain,sub:newChain}).event);
 const carlaRows=async()=>(await ledger({userId:uR})).map(r=>[r.concept,r.amount,r.sourceKey.includes(':s'),r.batchMonth]);
 assert.deepEqual(await carlaRows(),[['payment1',9000,false,month(-5)],['payment2',9000,false,month(-5)]],'undecided: the return generates nothing and the old count does not continue');
 pending=expectStatus(await decisions(admin),200,'decisions').pending.find(i=>i.id===back.id);
 assert.deepEqual([pending?.kind,pending?.question],['return','¿La vuelta la provocó el vendedor?']);
 expectStatus(await decide(admin,back.id,true),200,'the seller caused the return');
 assert.deepEqual(await carlaRows(),[['payment1',9000,false,month(-5)],['payment2',9000,false,month(-5)],['payment1',9000,true,month(-1)],['payment2',9000,true,month(-1)]],'yes: a new sale with its own batch');
 expectStatus(await decide(admin,back.id,false),200,'changed to no');
 assert.equal(net(await ledger({userId:uR})),18000,'no: only the first sale remains');

 // --- Reimputation grace: a released credit is held 30 Argentina days; the daily sweep compensates it once the grace expires ---
 const uG=uid('ug');
 const g1=credit(uG,{seq:1,offset:-1});
 await deliver(g1.event);
 await linkTo(uG,carla,admin);
 const released=envelope({type:'payment.released',userId:uG,occurredAt:at(0),data:{creditId:g1.creditId,subscriptionId:`sub-${uG}`,chainId:`chain-${uG}`,sequence:1,reason:'reimputed',releasedAt:new Date().toISOString()}});
 await deliver(released);
 assert.equal(net(await ledger({userId:uG})),9000,'within the grace window the released credit still counts');
 await sql`UPDATE hospeda_payments SET released_at=now()-interval '35 days' WHERE credit_id=${g1.creditId}`.execute(db);
 await runDailyEarningsSweep();
 assert.equal(net(await ledger({userId:uG})),0,'the daily sweep compensates once the grace expired, without «Recalcular»');
 await runDailyEarningsSweep();
 assert.equal((await ledger({userId:uG})).length,2,'the sweep runs once per Argentina day and is idempotent');

 // --- «Recalcular ganancias»: admin only, idempotent, corrects after a start date change ---
 expectStatus(await recalculate(ana),403,'a seller cannot recalculate');
 const firstRun=expectStatus(await recalculate(admin),200,'recalculate');
 assert.ok(firstRun.clients>0&&firstRun.batches>0,'it walks clients and batches');
 assert.equal(expectStatus(await recalculate(admin),200,'recalculate again').inserted,0,'running it twice adds nothing');
 const ubBefore=net(await ledger({userId:uB}));
 process.env.HOSPEDA_EARNINGS_START_DATE=`${month(-3)}-01`;
 assert.ok(expectStatus(await recalculate(admin),200,'recalculate with a later start').inserted>0);
 assert.equal(net(await ledger({userId:uB})),0,'a client whose payment 1 now predates the start date is compensated');
 process.env.HOSPEDA_EARNINGS_START_DATE=savedStart;
 expectStatus(await recalculate(admin),200,'recalculate with the original start');
 assert.equal(net(await ledger({userId:uB})),ubBefore,'and restored when the start date goes back');
 assert.equal(expectStatus(await recalculate(admin),200,'recalculate once more').inserted,0);

 // --- The ledger is append-only: no UPDATE (seller_email included), DELETE or TRUNCATE; only the email cascade moves rows ---
 await assert.rejects(sql`UPDATE seller_earnings SET amount=1 WHERE user_id=${uA}`.execute(db),/append-only/);
 await assert.rejects(sql`UPDATE seller_earnings SET seller_email=${bea.email} WHERE user_id=${uA}`.execute(db),/append-only/,'a direct seller_email change fails');
 await assert.rejects(sql`DELETE FROM seller_earnings WHERE user_id=${uA}`.execute(db),/append-only/);
 await assert.rejects(sql`TRUNCATE seller_earnings`.execute(db),/append-only/,'TRUNCATE fails');
 const beaRows=(await ledger({sellerEmail:bea.email})).length,renamed=`renamed-${bea.email}`;
 await sql`UPDATE users SET email=${renamed} WHERE id=${bea.id}`.execute(db);
 assert.equal((await ledger({sellerEmail:renamed})).length,beaRows,'a user email change cascades to the ledger');
 await sql`UPDATE users SET email=${bea.email} WHERE id=${bea.id}`.execute(db);

 console.log('hospeda earnings tests passed');
}finally{
 await finish();
}
