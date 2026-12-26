import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {listGET,detailGET,decidePOST,pendingGET} from '../src/endpoints/admin_hospeda_links';
import {syncGET} from '../src/endpoints/admin_hospeda';
import type {SyncOutput} from '../src/endpoints/admin_hospeda.schema';
import type {DecideOutput,DetailOutput,ListOutput,PendingOutput} from '../src/endpoints/admin_hospeda_links.schema';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import {get as commercialGET} from '../src/endpoints/commercial';
import type {CommercialDetail} from '../src/endpoints/commercial.schema';
import {handle as timelineGET} from '../src/endpoints/business_timeline_GET';
import type {OutputType as TimelineOutput} from '../src/endpoints/business_timeline_GET.schema';
import {kickHospedaProcessor,storeHospedaEvent} from '../src/helpers/hospedaProcessor';
import {hospedaEnvelopeSchema} from '../src/helpers/hospedaContract';
import {HOSPEDA_CAUSES,HOSPEDA_SALE_REJECTED_OTHER,HOSPEDA_SALE_REJECTED_TRIAL,STALE_TRIAL_EXPIRY_CAUSE,TRIAL_ENDED_TASK_TITLE,type LinkCandidate} from '../src/helpers/hospedaLinkRules';
import {HOSPEDA_SYSTEM_EMAIL} from '../src/helpers/hospedaLinking';
import {post as qualityPOST} from '../src/endpoints/dataQuality';
import type {MergePreview} from '../src/endpoints/dataQuality.schema';
import {businessFields} from '../src/helpers/dataNormalization';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';
import {envelope,planRef,sampleData} from './lib/hospedaFixtures';

/** Spec 113 phase 1b: link suggestions, the admin decision, automatic transitions from Hospeda and «En prueba» by hand. */
const uid=(tag:string)=>`${tag}-${stamp}`;
const phone=()=>`34${String(Math.floor(Math.random()*1e8)).padStart(8,'0')}`;
type Envelope=ReturnType<typeof envelope>;
async function deliver(...events:Envelope[]) {
 for(const event of events)assert.ok(await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(event),via:'push'}),`event ${event.type} seq ${event.seq} was stored, not dropped as a duplicate`);
 await kickHospedaProcessor();
 const failed=await db.selectFrom('hospedaEvents').select(['type','processError']).where('eventId','in',events.map(e=>e.id)).where('processedAt','is',null).execute();
 assert.deepEqual(failed,[],'every delivered event processes');
}
const userEvent=(userId:string,{mobile=null,whatsapp=null,email=`${userId}@example.com`,name='Dueña Ejemplo',type='user.created',occurredAt='2027-01-01T10:00:00.000Z'}:{mobile?:string|null;whatsapp?:string|null;email?:string;name?:string;type?:string;occurredAt?:string}={})=>
 envelope({type,userId,occurredAt,data:{...sampleData['user.created'],userId,email,displayName:name,firstName:null,lastName:null,phones:{mobile,whatsapp,work:null,home:null},city:'Colón'}});
const listingEvent=(userId:string,{name,phone:listingPhone=null,city='Colón'}:{name:string;phone?:string|null;city?:string})=>
 envelope({type:'listing.created',userId,data:{...sampleData['listing.created'],listingId:uid(`listing-${userId}`),ownerUserId:userId,name,phone:listingPhone,email:null,city}});
const trialStarted=(userId:string,{endsAt='2027-01-31T15:00:00.000Z',historical=false}:{endsAt?:string;historical?:boolean}={})=>
 envelope({type:'trial.started',userId,historical,occurredAt:'2027-01-01T12:00:00.000Z',data:{trialId:`t-${userId}`,startedAt:'2027-01-01T12:00:00.000Z',endsAt}});
const trialEnded=(userId:string,outcome:'expired'|'converted',historical=false)=>
 envelope({type:'trial.ended',userId,historical,occurredAt:'2027-01-31T15:00:00.000Z',data:{trialId:`t-${userId}`,outcome,endedAt:'2027-01-31T15:00:00.000Z'}});
const credited=(userId:string,{historical=false,sequence=1}:{historical?:boolean;sequence?:number}={})=>{
 const creditId=uid(`credit-${userId}-${sequence}`);
 return envelope({type:'payment.credited',userId,historical,occurredAt:'2027-02-01T12:00:00.000Z',naturalKey:`payment.credited:${creditId}`,
  data:{...sampleData['payment.credited'],creditId,sequence,chainId:`chain-${userId}`,subscriptionId:`sub-${userId}`,creditedAt:'2027-02-01T12:00:00.000Z',plan:planRef()}});
};
const link=(userId:string,vertical='accommodation')=>db.selectFrom('hospedaLinks').selectAll().where('userId','=',userId).where('vertical','=',vertical).executeTakeFirstOrThrow();
/** The same event about the client's venue vertical. */
const venue=(event:Envelope):Envelope=>({...event,subject:{...event.subject,vertical:'venue'}});
const subscriptionCreated=(userId:string)=>envelope({type:'subscription.created',userId,occurredAt:'2027-01-02T00:00:00.000Z',data:{...sampleData['subscription.created'],subscriptionId:`sub-${userId}`,chainId:`chain-${userId}`,status:'PENDING'}});
const statusChanged=(userId:string,to:string,occurredAt:string)=>envelope({type:'subscription.status_changed',userId,occurredAt,data:{subscriptionId:`sub-${userId}`,chainId:`chain-${userId}`,from:'PENDING',to,cancellationReason:null,serviceEndsAt:null}});
const pendingSale=(accountId:string,sellerEmail:string,previousStatus:'contacted'|'interested'='contacted')=>db.insertInto('crmAccountSales').values({accountId,sellerEmail,previousStatus}).returning('id').executeTakeFirstOrThrow();
const sale=(id:string|number)=>db.selectFrom('crmAccountSales').selectAll().where('id','=',String(id)).executeTakeFirstOrThrow();
/** A trial that started and expired unpaid long ago (the projection keeps occurred_at order, so both events are old). */
const oldExpiredTrial=(userId:string)=>[
 envelope({type:'trial.started',userId,occurredAt:'2026-08-01T12:00:00.000Z',data:{trialId:`t-${userId}`,startedAt:'2026-08-01T12:00:00.000Z',endsAt:'2026-09-01T12:00:00.000Z'}}),
 envelope({type:'trial.ended',userId,occurredAt:'2026-09-01T12:00:00.000Z',data:{trialId:`t-${userId}`,outcome:'expired',endedAt:'2026-09-01T12:00:00.000Z'}}),
];
const decisionSummary=async(accountId:string)=>(await sql<{summary:string}>`SELECT metadata->>'summary' AS summary FROM crm_commercial_journal WHERE account_id=${accountId} AND action='hospeda_link_decided' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0]?.summary??'';
const eventNote=async(event:Envelope)=>{const row=await db.selectFrom('hospedaEvents').select(['processNote','processError']).where('eventId','=',event.id).executeTakeFirstOrThrow();assert.equal(row.processError,null,'a note is not an error');return row.processNote;};
const account=(id:string)=>db.selectFrom('crmAccounts').selectAll().where('id','=',id).executeTakeFirstOrThrow();
const pendingTasks=(id:string,kind:string)=>db.selectFrom('crmTasks').selectAll().where('accountId','=',id).where('kind','=',kind as 'trial_ended').where('status','=','pending').execute();
const lastStatusJournal=async(id:string)=>(await sql<{origin:string;cause:string;after:string}>`SELECT metadata->>'origin' AS origin,metadata->>'cause' AS cause,metadata->'after'->>'status' AS after
 FROM crm_commercial_journal WHERE account_id=${id} AND metadata->'after' ? 'status' AND action<>'hospeda_link_decided' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0];
const noticeCount=async(email:string)=>(await db.selectFrom('crmNotices').select(sql<number>`count(*)::int`.as('n')).where('userEmail','=',email).executeTakeFirstOrThrow()).n;

const decide=(linkId:string|number,body:Record<string,unknown>,user:TestUser)=>call<DecideOutput&ApiError>(decidePOST,{user,path:`/_api/admin/hospeda/links/${linkId}/decide`,body});
const confirm=async(userId:string,body:Record<string,unknown>,user:TestUser,vertical='accommodation')=>{const l=await link(userId,vertical);return decide(l.id,{action:'confirm',expectedVersion:l.version,...body},user);};

try{
 const admin=await makeUser({role:'admin',tag:'hl-admin'}),ana=await makeUser({role:'user',tag:'hl-ana'}),bea=await makeUser({role:'user',tag:'hl-bea'});

 // --- Suggestions: created on trial.started, ranked with the pending-sale and vertical bonuses, never confirmed alone (I2) ---
 const u1=uid('u-l1'),p1=phone(),name1=`Cabañas Río ${stamp}`;
 const x=await makeAccount({nombre:name1,ciudad:'Colón',telefono:p1,assignedUserEmail:ana.email,status:'sold_pending'});
 await db.insertInto('crmAccountClassifications').values({accountId:x,tipo:'Alojamiento'}).execute();
 const saleX=await db.insertInto('crmAccountSales').values({accountId:x,sellerEmail:ana.email,previousStatus:'interested'}).returning('id').executeTakeFirstOrThrow();
 const other=await makeAccount({nombre:`Otro negocio ${stamp}`,ciudad:'Paraná',telefono:phone()});
 await deliver(userEvent(u1,{mobile:p1}),listingEvent(u1,{name:name1}),trialStarted(u1));
 let l1=await link(u1);
 const top=(l1.candidates as LinkCandidate[])[0]!;
 assert.equal(l1.status,'suggested');assert.equal(l1.accountId,null,'never confirmed automatically, not even with an exact phone');
 assert.equal(top.accountId,x);
 for(const reason of ['phone','name','sold_pending','vertical'])assert.ok(top.reasons.includes(reason as never),`reason ${reason}`);
 assert.equal((await account(x)).status,'sold_pending','a suggestion never touches the business');
 // Recompute on user.updated: a new WhatsApp brings another candidate; the version does not move.
 const p2=phone(),y=await makeAccount({nombre:`Kiosco ${stamp}`,ciudad:'Colón',whatsapp:p2});
 await deliver(userEvent(u1,{mobile:p1,whatsapp:p2,type:'user.updated',occurredAt:'2027-01-02T10:00:00.000Z'}));
 const refreshed=await link(u1);
 assert.ok((refreshed.candidates as LinkCandidate[]).some(c=>c.accountId===y),'user.updated recomputes the candidates');
 assert.ok(!(refreshed.candidates as LinkCandidate[]).some(c=>c.accountId===other));
 assert.equal(refreshed.version,l1.version,'recomputing does not make the admin decision stale');
 l1=refreshed;

 // --- Permissions: every admin route is 403 for a seller ---
 expectStatus(await call(listGET,{user:ana,path:'/_api/admin/hospeda/links'}),403,'seller list');
 expectStatus(await call(detailGET,{user:ana,path:`/_api/admin/hospeda/links/${l1.id}`}),403,'seller detail');
 expectStatus(await call(pendingGET,{user:ana,path:'/_api/admin/hospeda/pending'}),403,'seller pending');
 expectStatus(await decide(l1.id,{action:'dismiss',expectedVersion:l1.version},ana),403,'seller decide');

 // --- Reads: list with search, pending count, detail with the business panel ---
 const listed=expectStatus(await call<ListOutput&ApiError>(listGET,{user:admin,path:'/_api/admin/hospeda/links',query:{status:'suggested',q:`rio ${stamp}`}}),200,'list');
 const row=listed.rows.find(r=>r.id===String(l1.id));
 assert.ok(row,'accent-insensitive search finds the listing name');
 assert.deepEqual([row.listingName,row.trial.status,row.city,row.contact.phone],[name1,'active','Colón',p2]);
 assert.ok(listed.counts.suggested>=1);
 assert.ok(expectStatus(await call<PendingOutput&ApiError>(pendingGET,{user:admin,path:'/_api/admin/hospeda/pending'}),200,'pending').count>=1);
 assert.equal(expectStatus(await call<DetailOutput&ApiError>(detailGET,{user:admin,path:`/_api/admin/hospeda/links/${l1.id}`}),200,'detail').account,null,'a suggestion shows no business until the admin picks one (the top candidate is not preselected)');
 const detail=expectStatus(await call<DetailOutput&ApiError>(detailGET,{user:admin,path:`/_api/admin/hospeda/links/${l1.id}`,query:{accountId:x}}),200,'detail with panel');
 assert.equal(detail.account?.id,x);
 // The admin recognizes each candidate by its live contact data, main person first, without picking it.
 await db.updateTable('crmAccounts').set({direccion:'San Martín 123',whatsapp:p1}).where('id','=',x).execute();
 await db.insertInto('crmContacts').values([{accountId:x,name:'Beto Socio',isPrimary:false},{accountId:x,name:'Marta Dueña',position:'Dueña',phone:p1,isPrimary:true},{accountId:x,name:'Persona borrada',deletedAt:new Date()}]).execute();
 const info=expectStatus(await call<DetailOutput&ApiError>(detailGET,{user:admin,path:`/_api/admin/hospeda/links/${l1.id}`}),200,'detail with contact data').businesses.find(b=>b.id===String(x));
 assert.deepEqual([info?.phone,info?.whatsapp,info?.address,info?.city,info?.rubros],[p1,p1,'San Martín 123','Colón',['Alojamiento']]);
 assert.deepEqual(info?.people.map(p=>p.name),['Marta Dueña','Beto Socio']);
 assert.deepEqual([detail.account?.responsible?.email,detail.account?.pendingSale?.sellerEmail],[ana.email,ana.email]);
 assert.ok(detail.sellers.some(s=>s.email===ana.email));
 assert.equal(detail.hospeda.user?.email,`${u1}@example.com`);
 expectStatus(await call(detailGET,{user:admin,path:'/_api/admin/hospeda/links/999999999999'}),404,'missing link');

 // --- Confirm in trial → En prueba; same seller confirms the pending sale; notice, journal, Historia, record banner ---
 const anaNotices=await noticeCount(ana.email);
 const confirmed=expectStatus(await confirm(u1,{business:{kind:'existing',accountId:x},attribution:'seller'},admin),200,'confirm in trial');
 assert.deepEqual([confirmed.account?.status,confirmed.sale?.outcome,confirmed.link.status],['trial','confirmed','confirmed']);
 l1=await link(u1);
 assert.deepEqual([l1.sellerEmail,l1.attribution,l1.commissionBase,l1.decidedByEmail],[ana.email,'seller','list',admin.email],'seller defaults to the responsible');
 assert.equal((await db.selectFrom('crmAccountSales').select('status').where('id','=',saleX.id).executeTakeFirstOrThrow()).status,'confirmed');
 assert.deepEqual(await lastStatusJournal(x),{origin:'hospeda',cause:HOSPEDA_CAUSES.confirmTrial,after:'trial'});
 assert.equal(await noticeCount(ana.email),anaNotices+1,'one notice to the attributed seller');
 assert.equal((await db.selectFrom('crmNotices').select('kind').where('userEmail','=',ana.email).orderBy('id','desc').executeTakeFirstOrThrow()).kind,'hospeda_link_decided');
 expectStatus(await decide(l1.id,{action:'confirm',expectedVersion:l1.version-1,attribution:'none'},admin),409,'stale expectedVersion');
 const record=expectStatus(await call<CommercialDetail&ApiError>(commercialGET,{user:ana,path:'/_api/commercial',query:{accountId:x}}),200,'record');
 assert.equal(record.trialEndsAt?.toISOString(),'2027-01-31T15:00:00.000Z','the seller sees «En prueba hasta el …»');
 const adminTimeline=expectStatus(await call<TimelineOutput&ApiError>(timelineGET,{user:admin,path:'/_api/business/timeline',query:{accountId:x}}),200,'admin timeline');
 assert.ok(adminTimeline.items.some(i=>i.kind==='hospeda_link'&&i.summary.startsWith('Vínculo con Hospeda confirmado')),'admin sees the link decision in Historia');
 const sellerTimeline=expectStatus(await call<TimelineOutput&ApiError>(timelineGET,{user:ana,path:'/_api/business/timeline',query:{accountId:x}}),200,'seller timeline');
 assert.ok(!sellerTimeline.items.some(i=>i.kind==='hospeda_link'),'a seller never sees it');
 assert.ok(sellerTimeline.items.some(i=>i.kind==='status_change'&&i.origin==='hospeda'));

 // --- Live first payment → Cliente; contact tasks closed ---
 await db.insertInto('crmTasks').values({accountId:x,title:'Volver a contactar',typeId:'followup',assignedUserEmail:ana.email,dueDate:'2027-03-01',kind:'next_contact',origin:'automatic'}).execute();
 await deliver(credited(u1));
 assert.equal((await account(x)).status,'client','first payment → Cliente');
 assert.deepEqual(await lastStatusJournal(x),{origin:'hospeda',cause:HOSPEDA_CAUSES.firstPayment,after:'client'});
 assert.equal((await pendingTasks(x,'next_contact')).length,0,'contact tasks close when it pays');

 // --- Correction of a confirmed link: base and attribution, journal, status unchanged ---
 const corrected=expectStatus(await confirm(u1,{attribution:'none',commissionBase:'charged',fichaCompleta:true,note:'Entró solo'},admin),200,'correction');
 assert.deepEqual([corrected.account?.status,corrected.sale,corrected.previousAccount],['client',null,null]);
 l1=await link(u1);
 assert.deepEqual([l1.attribution,l1.sellerEmail,l1.commissionBase,l1.fichaCompleta,l1.note],['none',null,'charged',true,'Entró solo']);
 assert.equal((await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${x} AND action='hospeda_link_decided' AND metadata->>'decision'='corrected'`.execute(db)).rows[0]!.n,1);

 // --- Confirm after payment → Cliente; another seller's pending sale is rejected without a retake task ---
 const u2=uid('u-l2'),z=await makeAccount({nombre:`Posada ${stamp}`,assignedUserEmail:bea.email,status:'sold_pending'});
 const saleZ=await db.insertInto('crmAccountSales').values({accountId:z,sellerEmail:bea.email,previousStatus:'contacted'}).returning('id').executeTakeFirstOrThrow();
 await db.insertInto('crmTasks').values({accountId:z,title:'Preguntarle cómo le va',typeId:'followup',assignedUserEmail:bea.email,dueDate:'2027-03-01',kind:'sold_followup',origin:'automatic'}).execute();
 await deliver(userEvent(u2),credited(u2));
 assert.equal((await link(u2)).status,'suggested','payment.credited creates a suggestion');
 const tasksBefore=(await db.selectFrom('crmTasks').select('id').where('accountId','=',z).execute()).length;
 const paid=expectStatus(await confirm(u2,{business:{kind:'existing',accountId:z},attribution:'seller',sellerEmail:ana.email},admin),200,'confirm after payment');
 assert.deepEqual([paid.account?.status,paid.sale?.outcome],['client','rejected']);
 const rejected=await db.selectFrom('crmAccountSales').selectAll().where('id','=',saleZ.id).executeTakeFirstOrThrow();
 assert.deepEqual([rejected.status,rejected.rejectReason],['rejected',HOSPEDA_SALE_REJECTED_OTHER]);
 assert.equal((await db.selectFrom('crmTasks').select('id').where('accountId','=',z).execute()).length,tasksBefore,'no retake task');
 assert.equal((await pendingTasks(z,'sold_followup')).length,0,'the follow-up task is cancelled');
 assert.deepEqual(await lastStatusJournal(z),{origin:'hospeda',cause:HOSPEDA_CAUSES.confirmPaid,after:'client'});

 // --- Confirm after an expired trial → Interesado + task to the responsible (I7) ---
 const u3=uid('u-l3'),w=await makeAccount({nombre:`Hostería ${stamp}`,assignedUserEmail:ana.email,status:'contacted'});
 await deliver(userEvent(u3),trialStarted(u3),trialEnded(u3,'expired'));
 const expired=expectStatus(await confirm(u3,{business:{kind:'existing',accountId:w},attribution:'none'},admin),200,'confirm after expiry');
 assert.deepEqual([expired.account?.status,expired.task?.title],['interested',TRIAL_ENDED_TASK_TITLE]);
 assert.equal((await pendingTasks(w,'trial_ended'))[0]?.assignedUserEmail,ana.email);

 // --- Live trial expiry → Interesado + task; converted without payment stays En prueba until the subscription is lost ---
 const u4=uid('u-l4'),v=await makeAccount({nombre:`Camping ${stamp}`,assignedUserEmail:ana.email,status:'interested'});
 await deliver(userEvent(u4),trialStarted(u4));
 assert.equal(expectStatus(await confirm(u4,{business:{kind:'existing',accountId:v},attribution:'seller'},admin),200,'confirm u4').account?.status,'trial');
 await deliver(trialEnded(u4,'expired'));
 assert.equal((await account(v)).status,'interested','live expiry → Interesado');
 assert.deepEqual(await lastStatusJournal(v),{origin:'hospeda',cause:HOSPEDA_CAUSES.trialEnded,after:'interested'});
 assert.equal((await pendingTasks(v,'trial_ended')).length,1);
 const u9=uid('u-l9'),s9=await makeAccount({nombre:`Bungalows ${stamp}`,assignedUserEmail:bea.email,status:'interested'});
 await deliver(userEvent(u9),trialStarted(u9),envelope({type:'subscription.created',userId:u9,occurredAt:'2027-01-02T00:00:00.000Z',data:{...sampleData['subscription.created'],subscriptionId:`sub-${u9}`,chainId:`chain-${u9}`,status:'PENDING'}}));
 expectStatus(await confirm(u9,{business:{kind:'existing',accountId:s9},attribution:'seller'},admin),200,'confirm u9');
 await deliver(trialEnded(u9,'converted'));
 assert.equal((await account(s9)).status,'trial','converted without payment stays En prueba');
 await deliver(envelope({type:'subscription.status_changed',userId:u9,occurredAt:'2027-02-02T00:00:00.000Z',data:{subscriptionId:`sub-${u9}`,chainId:`chain-${u9}`,from:'PENDING',to:'CHARGE_DECLINED',cancellationReason:null,serviceEndsAt:null}}));
 assert.equal((await account(s9)).status,'interested','declined without any payment → Interesado');
 assert.equal((await pendingTasks(s9,'trial_ended'))[0]?.assignedUserEmail,bea.email);

 // --- Historical events: suggestions yes; no transitions, tasks or notices ---
 const u5=uid('u-l5'),t5=await makeAccount({nombre:`Apart ${stamp}`,assignedUserEmail:ana.email,status:'interested'});
 await deliver(userEvent(u5),trialStarted(u5));
 expectStatus(await confirm(u5,{business:{kind:'existing',accountId:t5},attribution:'seller'},admin),200,'confirm u5');
 const notices5=await noticeCount(ana.email);
 await deliver(trialEnded(u5,'expired',true),credited(u5,{historical:true}));
 assert.equal((await account(t5)).status,'trial','historical events never move a business');
 assert.equal((await pendingTasks(t5,'trial_ended')).length,0,'nor create tasks');
 assert.equal(await noticeCount(ana.email),notices5,'nor notices');
 const u6=uid('u-l6');
 await deliver(userEvent(u6),trialStarted(u6,{historical:true}));
 assert.equal((await link(u6)).status,'suggested','historical events still suggest');

 // --- Moving a link A → B: B takes the proper status; A only changes with previousAccountStatus ---
 const b1=await makeAccount({nombre:`Destino B1 ${stamp}`,assignedUserEmail:bea.email,status:'contacted'});
 const moved=expectStatus(await confirm(u4,{business:{kind:'existing',accountId:b1},attribution:'seller'},admin),200,'move without status');
 assert.deepEqual([moved.account?.id,moved.account?.status,moved.previousAccount?.id,moved.previousAccount?.status],[b1,'interested',v,'interested'],'A unchanged, B from the projection');
 assert.equal((await link(u4)).sellerEmail,bea.email,'the seller defaults to the new responsible');
 const b2=await makeAccount({nombre:`Destino B2 ${stamp}`,assignedUserEmail:ana.email,status:'new'});
 const moved2=expectStatus(await confirm(u4,{business:{kind:'existing',accountId:b2},attribution:'seller',previousAccountStatus:'not_interested'},admin),200,'move with status');
 assert.deepEqual([moved2.previousAccount?.id,moved2.previousAccount?.status,(await account(b1)).status],[b1,'not_interested','not_interested']);
 assert.deepEqual(await lastStatusJournal(b1),{origin:'manual',cause:`El vínculo con Hospeda pasó a H${b2}`,after:'not_interested'});
 assert.equal((await sql<{n:number}>`SELECT count(*)::int AS n FROM crm_commercial_journal WHERE account_id=${b1} AND action='hospeda_link_decided' AND metadata->>'decision'='moved_out'`.execute(db)).rows[0]!.n,1);
 expectStatus(await confirm(u5,{attribution:'seller',previousAccountStatus:'new'},admin),400,'a previous status without a move');

 // --- Dismiss and undo ---
 let l6=await link(u6);
 expectStatus(await decide(l6.id,{action:'restore',expectedVersion:l6.version},admin),409,'only a dismissed link is restored');
 expectStatus(await decide(l6.id,{action:'dismiss',expectedVersion:l6.version,note:'Cuenta de prueba interna'},admin),200,'dismiss');
 expectStatus(await decide(l6.id,{action:'dismiss',expectedVersion:l6.version},admin),409,'stale dismiss');
 l6=await link(u6);
 assert.deepEqual([l6.status,l6.note],['dismissed','Cuenta de prueba interna']);
 expectStatus(await decide(l6.id,{action:'confirm',expectedVersion:l6.version,business:{kind:'existing',accountId:y},attribution:'none'},admin),409,'a dismissed link is not confirmed');
 await deliver(trialEnded(u6,'expired'));
 assert.equal((await link(u6)).status,'dismissed','events never reopen a dismissed link');
 expectStatus(await decide(l6.id,{action:'restore',expectedVersion:l6.version},admin),200,'restore');
 assert.equal((await link(u6)).status,'suggested');
 expectStatus(await confirm(u1,{action:'dismiss'},admin),409,'a confirmed link is corrected, not dismissed');

 // --- «No está en el CRM»: create from the Hospeda data with the duplicate logic ---
 const u7=uid('u-l7'),p7=phone(),name7=`Refugio Nuevo ${randomUUID().slice(0,6)}`;
 await deliver(userEvent(u7,{mobile:p7,name:'Rita Ejemplo'}),listingEvent(u7,{name:name7,phone:p7}),trialStarted(u7));
 expectStatus(await confirm(u7,{business:{kind:'create'},attribution:'seller'},admin),400,'creating for a seller needs the seller');
 const created=expectStatus(await confirm(u7,{business:{kind:'create'},attribution:'seller',sellerEmail:bea.email},admin),200,'create from Hospeda');
 const newAccount=await account(created.account!.id);
 assert.deepEqual([created.created,newAccount.nombre,newAccount.telefono,newAccount.assignedUserEmail,newAccount.status],[true,name7,p7,bea.email,'trial']);
 assert.ok(await db.selectFrom('crmAccountClassifications').select('id').where('accountId','=',created.account!.id).where('tipo','=','Alojamiento').executeTakeFirst(),'rubro from the vertical');
 const u8=uid('u-l8');
 await deliver(userEvent(u8,{mobile:p7}),listingEvent(u8,{name:`Otro nombre ${stamp}`,phone:p7}),trialStarted(u8));
 const duplicate=expectStatus(await confirm(u8,{business:{kind:'create'},attribution:'none'},admin),409,'a duplicate phone blocks the creation');
 assert.equal(duplicate.code,'DUPLICATE_BLOCKED');
 assert.equal((await link(u8)).status,'suggested','nothing was saved');
 expectStatus(await confirm(u8,{business:{kind:'create',confirmDuplicate:true},attribution:'none'},admin),200,'the admin may create anyway');


 // --- Payments never recompute the candidates of a suggestion (only creation and user / listing data do) ---
 await db.updateTable('hospedaLinks').set({candidates:sql`'[]'::jsonb`}).where('id','=',(await link(u6)).id).execute();
 await deliver(credited(u6));
 assert.deepEqual((await link(u6)).candidates,[],'payment.credited leaves the stored candidates alone');

 // --- Multi-link (one link per vertical): an expired venue trial never takes a Cliente business down ---
 const m1=await makeAccount({nombre:`Complejo ${stamp}`,assignedUserEmail:ana.email,status:'client'});
 const uv1=uid('u-v1');
 await deliver(userEvent(uv1),venue(trialStarted(uv1)),venue(trialEnded(uv1,'expired')));
 const venueOnClient=expectStatus(await confirm(uv1,{business:{kind:'existing',accountId:m1},attribution:'none'},admin,'venue'),200,'venue link on a Cliente business');
 assert.deepEqual([venueOnClient.account?.status,venueOnClient.task],['client',null],'stays Cliente, no task');
 assert.equal((await pendingTasks(m1,'trial_ended')).length,0);
 // ... and a venue expiry while the accommodation trial is active leaves it En prueba, without a task.
 const m2=await makeAccount({nombre:`Parador ${stamp}`,assignedUserEmail:ana.email,status:'interested'});
 const ua2=uid('u-a2'),uv2=uid('u-v2');
 await deliver(userEvent(ua2),trialStarted(ua2),userEvent(uv2),venue(trialStarted(uv2)));
 assert.equal(expectStatus(await confirm(ua2,{business:{kind:'existing',accountId:m2},attribution:'none'},admin),200,'accommodation on m2').account?.status,'trial');
 assert.equal(expectStatus(await confirm(uv2,{business:{kind:'existing',accountId:m2},attribution:'none'},admin,'venue'),200,'venue on m2').account?.status,'trial');
 await deliver(venue(trialEnded(uv2,'expired')));
 assert.equal((await account(m2)).status,'trial','the accommodation trial keeps it En prueba');
 assert.equal((await pendingTasks(m2,'trial_ended')).length,0,'no task while another link is in trial');
 await deliver(trialEnded(ua2,'expired'));
 assert.equal((await account(m2)).status,'interested','when no link is in trial or paid any more → Interesado');

 // --- Merge: the links follow the business that remains; an event on a link left on a merged business follows the merge ---
 const ms=await makeAccount({nombre:`Fusion origen ${stamp}`,assignedUserEmail:ana.email,status:'interested'}),md=await makeAccount({nombre:`Fusion destino ${stamp}`,assignedUserEmail:ana.email,status:'interested'});
 const um=uid('u-m');
 await deliver(userEvent(um),trialStarted(um));
 expectStatus(await confirm(um,{business:{kind:'existing',accountId:ms},attribution:'seller'},admin),200,'confirm on the merge source');
 const preview=expectStatus(await call<MergePreview&ApiError>(qualityPOST,{user:admin,path:'/_api/data_quality',body:{action:'merge_preview',sourceId:ms,destinationId:md}}),200,'merge preview');
 expectStatus(await call<ApiError>(qualityPOST,{user:admin,path:'/_api/data_quality',body:{action:'merge_confirm',sourceId:ms,destinationId:md,token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true}}),200,'merge');
 assert.equal(String((await link(um)).accountId),md,'the merge moves the link to the destination');
 await db.updateTable('hospedaLinks').set({accountId:ms}).where('id','=',(await link(um)).id).execute();// a link left behind (before this fix)
 await deliver(credited(um));
 assert.equal(String((await link(um)).accountId),md,'a live event follows merged_into_id and repairs the link');
 assert.equal((await account(md)).status,'client','the business that remains takes the transition');

 // --- Moving A → B while A has a pending sale: rejected (no retake), A back to its pre-sale status, then the admin's choice ---
 const ma=await makeAccount({nombre:`Mover A ${stamp}`,assignedUserEmail:ana.email,status:'interested'}),mb=await makeAccount({nombre:`Mover B ${stamp}`,assignedUserEmail:bea.email,status:'contacted'});
 const umv=uid('u-mv');
 await deliver(userEvent(umv),trialStarted(umv));
 expectStatus(await confirm(umv,{business:{kind:'existing',accountId:ma},attribution:'seller'},admin),200,'confirm on A');
 await db.updateTable('crmAccounts').set({status:'sold_pending'}).where('id','=',ma).execute();
 const saleA=await pendingSale(ma,ana.email,'contacted');
 const tasksA=(await db.selectFrom('crmTasks').select('id').where('accountId','=',ma).execute()).length;
 const movedA=expectStatus(await confirm(umv,{business:{kind:'existing',accountId:mb},attribution:'seller',previousAccountStatus:'not_interested'},admin),200,'move with a pending sale on A');
 assert.deepEqual([movedA.previousAccount?.status,(await sale(saleA.id)).status,(await sale(saleA.id)).rejectReason],['not_interested','rejected',HOSPEDA_SALE_REJECTED_OTHER]);
 assert.equal((await db.selectFrom('crmTasks').select('id').where('accountId','=',ma).execute()).length,tasksA,'no retake task on A');
 const aJournal=(await sql<{before:string;after:string;origin:string}>`SELECT metadata->'before'->>'status' AS before,metadata->'after'->>'status' AS after,metadata->>'origin' AS origin FROM crm_commercial_journal
  WHERE account_id=${ma} AND metadata->'after' ? 'status' AND action<>'hospeda_link_decided' ORDER BY id DESC LIMIT 2`.execute(db)).rows;
 assert.deepEqual(aJournal.map(r=>[r.before,r.after,r.origin]),[['contacted','not_interested','manual'],['sold_pending','contacted','hospeda']],'never straight from Aceptó');

 // --- Kept sales: a live trial start confirms it; an expiry rejects it even from Aceptó; a correction of the seller re-resolves it ---
 const k1=await makeAccount({nombre:`Kept 1 ${stamp}`,assignedUserEmail:ana.email,status:'sold_pending'}),sale1=await pendingSale(k1,ana.email);
 const uk1=uid('u-k1');
 await deliver(userEvent(uk1),subscriptionCreated(uk1));
 const kept=expectStatus(await confirm(uk1,{business:{kind:'existing',accountId:k1},attribution:'seller'},admin),200,'confirm without trial or payment');
 assert.deepEqual([kept.account?.status,kept.sale?.outcome],['sold_pending','kept']);
 await deliver(trialStarted(uk1));
 assert.equal((await account(k1)).status,'trial','a live trial start → En prueba');
 assert.deepEqual([(await sale(sale1.id)).status,(await sale(sale1.id)).decidedByEmail],['confirmed',HOSPEDA_SYSTEM_EMAIL],'the kept sale is confirmed by the system actor');
 assert.deepEqual(await lastStatusJournal(k1),{origin:'hospeda',cause:HOSPEDA_CAUSES.trialStarted,after:'trial'});
 const k2=await makeAccount({nombre:`Kept 2 ${stamp}`,assignedUserEmail:ana.email,status:'sold_pending'}),sale2=await pendingSale(k2,ana.email);
 const uk2=uid('u-k2');
 await deliver(userEvent(uk2),subscriptionCreated(uk2));
 expectStatus(await confirm(uk2,{business:{kind:'existing',accountId:k2},attribution:'seller'},admin),200,'confirm k2');
 await deliver(trialStarted(uk2,{historical:true}),trialEnded(uk2,'expired'));
 assert.equal((await account(k2)).status,'interested','an expiry moves a Aceptó business too');
 assert.deepEqual([(await sale(sale2.id)).status,(await sale(sale2.id)).rejectReason],['rejected',HOSPEDA_SALE_REJECTED_TRIAL]);
 const k2Task=(await pendingTasks(k2,'trial_ended'))[0];
 assert.deepEqual([k2Task?.assignedUserEmail,k2Task?.createdByEmail],[ana.email,null],'task to the attributed seller, created by the system');
 const k3=await makeAccount({nombre:`Kept 3 ${stamp}`,assignedUserEmail:ana.email,status:'sold_pending'}),sale3=await pendingSale(k3,ana.email,'interested');
 const uk3=uid('u-k3');
 await deliver(userEvent(uk3),subscriptionCreated(uk3));
 expectStatus(await confirm(uk3,{business:{kind:'existing',accountId:k3},attribution:'seller'},admin),200,'confirm k3');
 const anaBefore=await noticeCount(ana.email);
 const reattributed=expectStatus(await confirm(uk3,{attribution:'seller',sellerEmail:bea.email},admin),200,'correct the seller');
 assert.deepEqual([reattributed.account?.status,reattributed.sale?.outcome,(await sale(sale3.id)).rejectReason],['interested','rejected',HOSPEDA_SALE_REJECTED_OTHER]);
 const anaTitles=(await db.selectFrom('crmNotices').select('title').where('userEmail','=',ana.email).orderBy('id','desc').limit((await noticeCount(ana.email))-anaBefore).execute()).map(n=>n.title);
 assert.ok(anaTitles.some(t=>t.includes('ya no está a tu nombre')),'the previous seller hears she lost it');
 assert.ok(anaTitles.some(t=>t.includes('no quedó a tu nombre')),'and that her sale was rejected');

 // --- No contactar keeps the status change but never gets the task; archived and trashed get nothing, with a note on the event ---
 const dnc=await makeAccount({nombre:`DNC ${stamp}`,assignedUserEmail:ana.email,status:'interested',doNotContact:true});
 const ud=uid('u-dnc');
 await deliver(userEvent(ud),trialStarted(ud));
 expectStatus(await confirm(ud,{business:{kind:'existing',accountId:dnc},attribution:'seller'},admin),200,'confirm DNC');
 const dncEnd=trialEnded(ud,'expired');
 await deliver(dncEnd);
 assert.equal((await account(dnc)).status,'interested','No contactar still follows Hospeda');
 assert.equal((await pendingTasks(dnc,'trial_ended')).length,0,'but gets no «contactalo» task');
 assert.match((await lastStatusJournal(dnc))!.cause,/sin tarea: el negocio está en No contactar/);
 assert.match(await eventNote(dncEnd)??'',/No contactar/);
 for(const [tag,patch,pattern] of [['arch',{archivedAt:new Date()},/archivado/],['trash',{deletedAt:new Date()},/Papelera/]] as const){
  const acc=await makeAccount({nombre:`${tag} ${stamp}`,assignedUserEmail:ana.email,status:'interested'}),u=uid(`u-${tag}`);
  await deliver(userEvent(u),trialStarted(u));
  expectStatus(await confirm(u,{business:{kind:'existing',accountId:acc},attribution:'seller'},admin),200,`confirm ${tag}`);
  await db.updateTable('crmAccounts').set(patch).where('id','=',acc).execute();
  const ended=trialEnded(u,'expired');
  await deliver(ended);
  assert.equal((await account(acc)).status,'trial',`${tag}: no status change`);
  assert.equal((await pendingTasks(acc,'trial_ended')).length,0,`${tag}: no task`);
  assert.match(await eventNote(ended)??'',pattern,`${tag}: the event says why`);
 }

 // --- A stale lost-subscription event recovered by pull never moves the business (the projection is newer) ---
 const st=await makeAccount({nombre:`Stale ${stamp}`,assignedUserEmail:ana.email,status:'interested'}),us=uid('u-st');
 await deliver(userEvent(us),trialStarted(us),subscriptionCreated(us));
 expectStatus(await confirm(us,{business:{kind:'existing',accountId:st},attribution:'seller'},admin),200,'confirm stale');
 await deliver(trialEnded(us,'converted'),statusChanged(us,'ACTIVE','2027-02-05T00:00:00.000Z'));
 const stale=statusChanged(us,'CANCELLED','2027-02-03T00:00:00.000Z');
 await storeHospedaEvent({envelope:hospedaEnvelopeSchema.parse(stale),via:'pull'});await kickHospedaProcessor();
 assert.equal((await account(st)).status,'trial','a stale CANCELLED does not end the trial');
 assert.equal((await pendingTasks(st,'trial_ended')).length,0);

 // --- trial_ended assignee: the attributed seller if active, else the active responsible, else nobody (never the admin) ---
 const carl=await makeUser({role:'user',tag:'hl-carl'}),dani=await makeUser({role:'user',tag:'hl-dani'});
 const h1=await makeAccount({nombre:`Asignar 1 ${stamp}`,assignedUserEmail:ana.email,status:'interested'}),uh1=uid('u-h1');
 await deliver(userEvent(uh1),trialStarted(uh1));
 expectStatus(await confirm(uh1,{business:{kind:'existing',accountId:h1},attribution:'seller',sellerEmail:carl.email},admin),200,'confirm h1');
 await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',carl.email).execute();
 await deliver(trialEnded(uh1,'expired'));
 assert.equal((await pendingTasks(h1,'trial_ended'))[0]?.assignedUserEmail,ana.email,'inactive seller → the active responsible');
 const h2=await makeAccount({nombre:`Asignar 2 ${stamp}`,assignedUserEmail:dani.email,status:'interested'}),uh2=uid('u-h2');
 await deliver(userEvent(uh2),trialStarted(uh2));
 expectStatus(await confirm(uh2,{business:{kind:'existing',accountId:h2},attribution:'none'},admin),200,'confirm h2');
 await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',dani.email).execute();
 const h2End=trialEnded(uh2,'expired');
 await deliver(h2End);
 assert.equal((await account(h2)).status,'interested');
 assert.equal((await pendingTasks(h2,'trial_ended')).length,0,'nobody active → no task (not the admin who decided)');
 assert.match((await lastStatusJournal(h2))!.cause,/sin tarea: no hay vendedor ni responsable activo/);
 assert.match(await eventNote(h2End)??'',/no hay vendedor ni responsable activo/);
 const sync=expectStatus(await call<SyncOutput&ApiError>(syncGET,{user:admin,path:'/_api/admin/hospeda/sync'}),200,'sync');
 assert.match(sync.notes.find(n=>n.eventId===h2End.id)?.note??'',/no hay vendedor/,'diagnostics list the skipped-with-note events');


 // --- Owner decision: a trial that expired unpaid more than 30 days ago changes nothing on confirm (a pending sale is still rejected) ---
 const oldNi=await makeAccount({nombre:`Vieja prueba ${stamp}`,assignedUserEmail:ana.email,status:'not_interested'}),uo1=uid('u-o1');
 await deliver(userEvent(uo1),...oldExpiredTrial(uo1));
 const oldConfirm=expectStatus(await confirm(uo1,{business:{kind:'existing',accountId:oldNi},attribution:'seller'},admin),200,'confirm an old expiry');
 assert.deepEqual([oldConfirm.account?.status,oldConfirm.task],['not_interested',null],'old expiry: no status change, no task');
 assert.equal((await pendingTasks(oldNi,'trial_ended')).length,0);
 assert.ok((await decisionSummary(oldNi)).includes(STALE_TRIAL_EXPIRY_CAUSE),'the decision journal says why');
 const oldSold=await makeAccount({nombre:`Vieja venta ${stamp}`,assignedUserEmail:ana.email,status:'sold_pending'}),oldSale=await pendingSale(oldSold,ana.email,'contacted'),uo2=uid('u-o2');
 await deliver(userEvent(uo2),...oldExpiredTrial(uo2));
 const oldTasks=(await db.selectFrom('crmTasks').select('id').where('accountId','=',oldSold).execute()).length;
 const oldSoldConfirm=expectStatus(await confirm(uo2,{business:{kind:'existing',accountId:oldSold},attribution:'seller'},admin),200,'confirm an old expiry on Aceptó');
 assert.deepEqual([oldSoldConfirm.sale?.outcome,(await sale(oldSale.id)).rejectReason,oldSoldConfirm.account?.status],['rejected',HOSPEDA_SALE_REJECTED_TRIAL,'contacted'],'the sale does not stay pending');
 assert.equal((await db.selectFrom('crmTasks').select('id').where('accountId','=',oldSold).where('kind','in',['retake','trial_ended']).where('status','=','pending').execute()).length,0,'no retake and no trial_ended task');
 assert.ok((await db.selectFrom('crmTasks').select('id').where('accountId','=',oldSold).execute()).length<=oldTasks,'no task created');

 // --- Owner decision: attribution only to active sellers, never admins ---
 const ua=uid('u-adm');
 await deliver(userEvent(ua),trialStarted(ua));
 const toAdmin=expectStatus(await confirm(ua,{business:{kind:'existing',accountId:await makeAccount({assignedUserEmail:ana.email,status:'interested'})},attribution:'seller',sellerEmail:admin.email},admin),400,'an admin cannot be attributed');
 assert.equal(toAdmin.code,'SELLER_NOT_ALLOWED');
 const adminOwned=await makeAccount({assignedUserEmail:admin.email,status:'interested'});
 expectStatus(await confirm(ua,{business:{kind:'existing',accountId:adminOwned},attribution:'seller'},admin),400,'nor by defaulting to an admin responsible');
 expectStatus(await confirm(ua,{business:{kind:'create'},attribution:'seller',sellerEmail:admin.email},admin),400,'nor when creating the business');
 expectStatus(await confirm(u1,{attribution:'seller',sellerEmail:admin.email},admin),400,'nor in a correction');
 const sellersOnly=expectStatus(await call<DetailOutput&ApiError>(detailGET,{user:admin,path:`/_api/admin/hospeda/links/${(await link(ua)).id}`}),200,'detail sellers');
 assert.ok(!sellersOnly.sellers.some(s=>s.email===admin.email)&&sellersOnly.sellers.every(s=>s.role==='user'),'the picker lists only sellers');

 // --- «En prueba» by hand: never a seller; an admin yes (not from Aceptó) ---
 const own=await makeAccount({assignedUserEmail:ana.email,status:'interested'});
 const setStatus=(user:TestUser,accountId:string,from:string,to:string)=>call<ApiError>(changeStatus,{user,path:'/_api/business/status',body:{accountId,expectedStatus:from,status:to}});
 expectStatus(await setStatus(ana,own,'interested','trial'),403,'a seller cannot set En prueba');
 expectStatus(await setStatus(admin,own,'interested','trial'),200,'an admin can');
 assert.equal((await account(own)).status,'trial');
 expectStatus(await setStatus(admin,own,'trial','contacted'),200,'and take it out');
 const sold=await makeAccount({assignedUserEmail:ana.email,status:'sold_pending'});
 expectStatus(await setStatus(admin,sold,'sold_pending','trial'),403,'not from Aceptó');

 console.log('hospeda linking tests passed');
}finally{
 await finish();
}
