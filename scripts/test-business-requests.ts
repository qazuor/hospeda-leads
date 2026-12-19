import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {get as listRequests,post as mutateRequests} from '../src/endpoints/business_requests';
import type {MutationOutput,OutputType} from '../src/endpoints/business_requests.schema';
import {get as reviewQueue,post as review} from '../src/endpoints/admin_review';
import type {OutputType as ReviewOutput} from '../src/endpoints/admin_review.schema';
import {get as commercialGET,post as commercial} from '../src/endpoints/commercial';
import type {CommercialDetail} from '../src/endpoints/commercial.schema';
import {NEW_BUSINESS_NOT_BLOCKED,REQUEST_NOT_APPLICABLE} from '../src/helpers/businessRequests';
import {handle as duplicatesGET} from '../src/endpoints/leads_duplicates_GET';
import type {OutputType as DuplicatesOutput} from '../src/endpoints/leads_duplicates_GET.schema';
import {handle as notDuplicatesPOST} from '../src/endpoints/leads_duplicates_POST';
import {handle as bulk} from '../src/endpoints/leads_bulk_POST';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-208: «Pedir que me lo pasen / asignen» (HU-08, D13) and its admin decision. */
const request=(user:TestUser,body:Record<string,unknown>)=>call<MutationOutput&ApiError>(mutateRequests,{user,path:'/_api/business_requests',body});
const requests=(user:TestUser,query:Record<string,string>={})=>call<OutputType&ApiError>(listRequests,{user,path:'/_api/business_requests',query});
const decide=(user:TestUser,body:Record<string,unknown>)=>call<{ok:true;message:string|null}&ApiError>(review,{user,path:'/_api/admin/review',body});
const owner=async(id:string)=>(await db.selectFrom('crmAccounts').select(['assignedUserEmail','archivedAt']).where('id','=',id).executeTakeFirstOrThrow());
try{
 const seller=await makeUser({role:'user',tag:'rq-seller'}),holder=await makeUser({role:'user',tag:'rq-holder'}),third=await makeUser({role:'user',tag:'rq-third'}),admin=await makeUser({role:'admin',tag:'rq-admin'});

 // Transfer: the business has a responsible. Same requestKey → same request; a second pending one → 409.
 const held=await makeAccount({assignedUserEmail:holder.email,status:'contacted'});
 const task=await db.insertInto('crmTasks').values({accountId:held,title:'Volver a contactar',typeId:'followup',assignedUserEmail:holder.email,dueDate:'2030-01-01',kind:'next_contact',origin:'automatic'}).returning('id').executeTakeFirstOrThrow();
 const key=randomUUID();
 const created=expectStatus(await request(seller,{action:'create',accountId:held,kind:'transfer',requestKey:key}),200,'create');
 assert.equal(created.status,'pending');
 assert.equal(expectStatus(await request(seller,{action:'create',accountId:held,kind:'transfer',requestKey:key}),200,'retry').id,created.id);
 assert.equal(expectStatus(await request(seller,{action:'create',accountId:held,kind:'transfer',requestKey:randomUUID()}),409,'pending twice').code,'REQUEST_PENDING');
 assert.equal(expectStatus(await request(seller,{action:'create',accountId:held,kind:'assign',requestKey:randomUUID()}),409,'kind changed').code,'REQUEST_KIND_CHANGED');
 assert.equal(expectStatus(await request(holder,{action:'create',accountId:held,kind:'transfer',requestKey:randomUUID()}),409,'already owned').code,'ALREADY_OWNED');
 assert.equal(expectStatus(await request(admin,{action:'create',accountId:held,kind:'transfer',requestKey:randomUUID()}),400,'admin').code,'ADMIN_REQUEST');
 const thirdRequest=expectStatus(await request(third,{action:'create',accountId:held,kind:'transfer',requestKey:randomUUID()}),200,'third');

 // Listing: sellers see their own; admins see all and never the holder's email.
 const own=expectStatus(await requests(seller),200,'own list').requests;
 assert.deepEqual(own.map(r=>r.id),[created.id]);
 const all=expectStatus(await requests(admin,{status:'pending'}),200,'admin list').requests;
 assert.ok(all.some(r=>r.id===created.id)&&all.some(r=>r.id===thirdRequest.id));
 assert.ok(!JSON.stringify(own).includes(holder.email));

 // Approve: business, automatic tasks and other pending requests; the requester gets request_decided; the holder nothing.
 expectStatus(await decide(seller,{action:'approve_request',requestId:created.id}),403,'seller cannot approve');
 expectStatus(await decide(admin,{action:'approve_request',requestId:created.id}),200,'approve');
 assert.equal((await owner(held)).assignedUserEmail,seller.email);
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(task.id)).executeTakeFirstOrThrow()).assignedUserEmail,seller.email);
 assert.equal((await db.selectFrom('crmBusinessRequests').select('status').where('id','=',thirdRequest.id).executeTakeFirstOrThrow()).status,'cancelled');
 const decided=await db.selectFrom('crmNotices').select(['title','link']).where('userEmail','=',seller.email).where('kind','=','request_decided').execute();
 assert.equal(decided.length,1);assert.match(decided[0]!.title,/Te pasaron/);
 assert.equal((await db.selectFrom('crmNotices').select('id').where('userEmail','=',seller.email).where('kind','=','business_assigned').execute()).length,0,'no duplicate assignment notice');
 assert.equal(expectStatus(await decide(admin,{action:'approve_request',requestId:created.id}),409,'twice').code,'REQUEST_ALREADY_DECIDED');

 // Linked seller group moves together.
 const peer=await makeAccount({assignedUserEmail:holder.email}),grouped=await makeAccount({assignedUserEmail:holder.email});
 expectStatus(await call(commercial,{user:admin,body:{action:'account_link',accountIds:[peer,grouped]}}),200,'link');
 const groupRequest=expectStatus(await request(seller,{action:'create',accountId:peer,kind:'transfer',requestKey:randomUUID()}),200,'group request');
 expectStatus(await decide(admin,{action:'approve_request',requestId:groupRequest.id}),200,'approve group');
 assert.equal((await owner(grouped)).assignedUserEmail,seller.email,'the linked business moves with it');

 // Assign: unassigned or archived. Approving an archived business unarchives it.
 const archived=await makeAccount({assignedUserEmail:holder.email,archived:true});
 assert.equal(expectStatus(await request(seller,{action:'create',accountId:archived,kind:'transfer',requestKey:randomUUID()}),409,'archived is assign').code,'REQUEST_KIND_CHANGED');
 const assignRequest=expectStatus(await request(seller,{action:'create',accountId:archived,kind:'assign',requestKey:randomUUID()}),200,'assign');
 expectStatus(await decide(admin,{action:'approve_request',requestId:assignRequest.id}),200,'approve archived');
 const restored=await owner(archived);assert.equal(restored.assignedUserEmail,seller.email);assert.equal(restored.archivedAt,null);

 // Reject with reason; cancel own; stale request becomes cancelled with «El pedido ya no aplica».
 const free=await makeAccount({assignedUserEmail:null});
 const toReject=expectStatus(await request(third,{action:'create',accountId:free,kind:'assign',requestKey:randomUUID()}),200,'to reject');
 expectStatus(await decide(admin,{action:'reject_request',requestId:toReject.id,reason:'Ya lo trabaja otra zona'}),200,'reject');
 assert.match((await db.selectFrom('crmNotices').select('body').where('userEmail','=',third.email).where('kind','=','request_decided').orderBy('id','desc').executeTakeFirstOrThrow()).body,/otra zona/);
 assert.equal((await owner(free)).assignedUserEmail,null);
 const toCancel=expectStatus(await request(third,{action:'create',accountId:free,kind:'assign',requestKey:randomUUID()}),200,'to cancel');
 expectStatus(await request(seller,{action:'cancel',requestId:toCancel.id}),403,'only the requester cancels');
 expectStatus(await request(third,{action:'cancel',requestId:toCancel.id}),200,'cancel');
 const stale=expectStatus(await request(third,{action:'create',accountId:free,kind:'assign',requestKey:randomUUID()}),200,'stale');
 await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',free).execute();
 assert.equal(expectStatus(await decide(admin,{action:'approve_request',requestId:stale.id}),200,'stale approve').message,REQUEST_NOT_APPLICABLE);
 assert.equal((await db.selectFrom('crmBusinessRequests').select('status').where('id','=',stale.id).executeTakeFirstOrThrow()).status,'cancelled');

 // No contactar businesses cannot be requested; trash is 404.
 const dnc=await makeAccount({assignedUserEmail:holder.email,doNotContact:true});
 assert.equal(expectStatus(await request(seller,{action:'create',accountId:dnc,kind:'transfer',requestKey:randomUUID()}),409,'dnc').code,'DO_NOT_CONTACT');
 expectStatus(await request(seller,{action:'create',accountId:free,kind:'assign',requestKey:randomUUID()}),404,'trashed');
 // Review of the referral modes: approving a transfer expands to the seller group, but a member handed over to the admin keeps its handover,
 // responsible and tasks. The same holds for a bulk responsible change.
 { const grouped=await makeAccount({assignedUserEmail:holder.email,status:'contacted'}),handed=await makeAccount({assignedUserEmail:admin.email,status:'contacted'}),follower=await makeAccount({assignedUserEmail:holder.email,status:'contacted'});
   await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='handover',referred_original_owner_email=${holder.email} WHERE id=${handed}`.execute(db);
   const adminTask=await db.insertInto('crmTasks').values({accountId:handed,title:'Tarea del pase',typeId:'followup',assignedUserEmail:admin.email,dueDate:new Date().toISOString().slice(0,10),kind:'manual',origin:'admin'}).returning('id').executeTakeFirstOrThrow();
   const group=await db.insertInto('crmAccountSellerGroups').values({createdBy:admin.email,note:'handover fixture'}).returning('id').executeTakeFirstOrThrow();
   for(const accountId of [grouped,handed,follower])await db.insertInto('crmAccountSellerGroupMembers').values({groupId:group.id,accountId,addedBy:admin.email}).execute();
   const groupRequest=expectStatus(await request(third,{action:'create',accountId:grouped,kind:'transfer',requestKey:randomUUID()}),200,'group transfer request');
   expectStatus(await decide(admin,{action:'approve_request',requestId:groupRequest.id}),200,'approve group transfer');
   assert.equal((await owner(follower)).assignedUserEmail,third.email,'a regular member follows the group');
   const kept=await db.selectFrom('crmAccounts').select(['assignedUserEmail','referredToLeandro','referralMode','referredOriginalOwnerEmail']).where('id','=',handed).executeTakeFirstOrThrow();
   assert.deepEqual([kept.assignedUserEmail,kept.referredToLeandro,kept.referralMode,kept.referredOriginalOwnerEmail],[admin.email,true,'handover',holder.email],'the handed-over member keeps its handover');
   assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(adminTask.id)).executeTakeFirstOrThrow()).assignedUserEmail,admin.email,'and its tasks');
   expectStatus(await call(bulk,{user:admin,path:'/_api/leads_bulk',body:{ids:[follower],changes:{assignedUserEmail:holder.email}}}),200,'bulk responsible change in the group');
   assert.equal((await owner(handed)).assignedUserEmail,admin.email,'a bulk change leaves the handed-over member too'); }

 // Review of ac1001ca, updated by the owner decision of 2026-12-19: a seller READS every live business (200 with `access`, read only), so the
 // request the server expects travels in `access.requestKind` instead of a 403; archived businesses of another seller still answer 403.
 // Archived business of another seller → 403 assign; referred (handed over) with no responsible → assign; No contactar → no request at all.
 const openReadOnly=async(user:TestUser,accountId:string)=>{const body=expectStatus(await call<CommercialDetail&ApiError>(commercialGET,{user,path:'/_api/commercial',query:{accountId}}),200,'foreign live business is readable');assert.equal(body.canModify,false,'read only');assert.equal(body.access?.readOnly,true);return body;};
 const openRecord=async(user:TestUser,accountId:string)=>expectStatus(await call<{code?:string;requestKind?:string|null}&ApiError>(commercialGET,{user,path:'/_api/commercial',query:{accountId}}),403,'record 403');
 const archivedOther=await makeAccount({assignedUserEmail:holder.email,archived:true});
 assert.deepEqual(await openRecord(third,archivedOther).then(b=>[b.code,b.requestKind]),['BUSINESS_OTHER_SELLER','assign']);
 expectStatus(await request(third,{action:'create',accountId:archivedOther,kind:'assign',requestKey:randomUUID()}),200,'archived request with the expected kind');
 const referredNobody=await makeAccount({});
 await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='handover',referred_original_owner_email=${holder.email} WHERE id=${referredNobody}`.execute(db);
 {const body=await openReadOnly(third,referredNobody);assert.deepEqual([body.access?.unassigned,body.access?.requestKind],[true,'assign']);}
 expectStatus(await request(third,{action:'create',accountId:referredNobody,kind:'assign',requestKey:randomUUID()}),200,'referred without responsible');
 assert.equal((await openReadOnly(third,dnc)).access?.requestKind,null,'No contactar can be read but not requested');
 // A merged business resolves to its merge target: the record opens the target, and the request goes there (never a 404 on the merged id).
 const mergeTarget=await makeAccount({assignedUserEmail:holder.email}),mergedAway=await makeAccount({assignedUserEmail:holder.email});
 await sql`UPDATE crm_accounts SET merged_into_id=${mergeTarget} WHERE id=${mergedAway}`.execute(db);
 const mergedBody=await openReadOnly(third,mergedAway);
 assert.deepEqual([mergedBody.account.id,mergedBody.access?.requestKind,mergedBody.mergedFrom?.id],[mergeTarget,'transfer',mergedAway]);
 expectStatus(await request(third,{action:'create',accountId:String(mergedBody.account.id),kind:'transfer',requestKey:randomUUID()}),200,'request on the merge target');
 // «Es otro negocio, pedirle al admin» (owner decision 2026-12-02): only when the duplicate check blocks; idempotent; the admin creates it
 // for the seller (responsible, verified, with its person) or answers that it is the same one. The seller never sees the holder's name.
 const word=`Rq${stamp.replace(/[0-9]/g,d=>'abcdefghij'[Number(d)]!)}`;
 const blocker=await makeAccount({nombre:`Cabañas del Río ${word}`,assignedUserEmail:holder.email,ciudad:'Colón'});
 const draft={nombre:`Cabanios del Rio ${word}`,ciudad:'Colón',rubro:'Alojamiento',whatsapp:'3447 15 700 456',telefono:'3447 700 123',personName:'Rosa',personRole:'Dueña'};
 assert.equal(expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),business:{...draft,nombre:`Posada Distinta ${word}`}}),409,'not blocked').error,NEW_BUSINESS_NOT_BLOCKED);
 assert.equal(expectStatus(await request(admin,{action:'create_new',requestKey:randomUUID(),business:draft}),400,'admin creates anyway').code,'ADMIN_REQUEST');
 expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),business:{...draft,rubro:'Otro'}}),400,'rubro validated');
 const newKey=randomUUID();
 // Owner decision N2: the optional «¿Por qué es otro negocio?» travels with the request (trimmed, max 500) and the admin reads it.
 expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),reason:'x'.repeat(501),business:draft}),400,'reason too long');
 const asked=expectStatus(await request(seller,{action:'create_new',requestKey:newKey,reason:'  Misma calle, otro dueño  ',business:draft}),200,'create_new');
 assert.equal(expectStatus(await request(seller,{action:'create_new',requestKey:newKey,business:draft}),200,'create_new retry').id,asked.id);
 assert.equal(expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),business:draft}),409,'create_new twice').code,'REQUEST_PENDING');
 const stored=await db.selectFrom('crmBusinessRequests').select(['accountId','kind','newBusiness','ownerAtRequest']).where('id','=',asked.id).executeTakeFirstOrThrow();
 assert.deepEqual([String(stored.accountId),stored.kind,stored.ownerAtRequest],[blocker,'new_business',holder.email]);assert.equal((stored.newBusiness as {nombre:string}).nombre,draft.nombre);
 assert.equal((stored.newBusiness as {reason?:string}).reason,'Misma calle, otro dueño');
 const queue=expectStatus(await call<ReviewOutput&ApiError>(reviewQueue,{user:admin,path:'/_api/admin/review'}),200,'review queue');
 const card=queue.items.find(item=>item.kind==='request'&&item.requestId===asked.id);
 assert.ok(card&&card.kind==='request');assert.equal(card.newBusiness?.reason,'Misma calle, otro dueño');assert.equal(card.newBusiness?.nombre,draft.nombre);
 // A «pasámelo» on the same business does not collide with the pending «es otro negocio».
 const transferToo=expectStatus(await request(seller,{action:'create',accountId:blocker,kind:'transfer',requestKey:randomUUID()}),200,'transfer alongside');
 expectStatus(await request(seller,{action:'cancel',requestId:transferToo.id}),200,'cancel transfer');
 const mineList=expectStatus(await requests(seller),200,'list with new_business').requests.find(r=>r.id===asked.id)!;
 assert.deepEqual([mineList.kind,mineList.newBusinessName,mineList.accountId],['new_business',draft.nombre,blocker]);
 assert.ok(!JSON.stringify(mineList).includes(holder.email));
 expectStatus(await decide(admin,{action:'approve_request',requestId:asked.id}),200,'approve new_business');
 const createdRow=await db.selectFrom('crmAccounts').selectAll().where('nombre','=',draft.nombre).executeTakeFirstOrThrow();
 assert.deepEqual([createdRow.assignedUserEmail,createdRow.ciudad,createdRow.whatsapp,createdRow.telefono,!!createdRow.verifiedAt],[seller.email,'Colón','3447 15 700 456','3447 700 123',true]);
 assert.equal((await db.selectFrom('crmContacts').select('name').where('accountId','=',String(createdRow.id)).executeTakeFirstOrThrow()).name,'Rosa');
 assert.equal((await owner(blocker)).assignedUserEmail,holder.email,'the blocking business does not move');
 assert.equal((await db.selectFrom('crmBusinessRequests').select('status').where('id','=',asked.id).executeTakeFirstOrThrow()).status,'approved');
 const createdNotice=await db.selectFrom('crmNotices').select(['title','link']).where('userEmail','=',seller.email).where('kind','=','request_decided').orderBy('id','desc').executeTakeFirstOrThrow();
 assert.deepEqual([createdNotice.title,createdNotice.link],[`Se creó ${draft.nombre}`,`/accounts/${createdRow.id}`]);
 // Owner decision 2026-12-02 (078): the approved «otro negocio» and the business it was confused with stop showing in Duplicados, even
 // when they share a phone. A manual «No son duplicados» does the same for another pair; sellers cannot call it.
 expectStatus(await call<ApiError>(duplicatesGET,{user:seller,path:'/_api/leads_duplicates'}),403,'a seller cannot list Duplicados');
 const duplicates=async()=>expectStatus(await call<DuplicatesOutput&ApiError>(duplicatesGET,{user:admin,path:'/_api/leads_duplicates'}),200,'duplicates').groups;
 const hasPair=(groups:DuplicatesOutput['groups'],a:string,b:string)=>groups.some(g=>g.leads.some(l=>l.accountId===a)&&g.leads.some(l=>l.accountId===b));
 const pairRow=await db.selectFrom('crmBusinessNotDuplicates').selectAll().where('accountA','=',[blocker,String(createdRow.id)].sort((x,y)=>Number(x)-Number(y))[0]!).executeTakeFirstOrThrow();
 assert.deepEqual([pairRow.source,pairRow.reason,pairRow.decidedByEmail],['new_business_request','Misma calle, otro dueño',admin.email]);
 assert.equal((await db.selectFrom('crmBusinessNotDuplicates').select('id').where(eb=>eb.or([eb('accountA','=',String(createdRow.id)),eb('accountB','=',String(createdRow.id))])).execute()).length,1,'only the blocker the admin saw is marked');
 await db.updateTable('crmAccounts').set({telefono:'3447 700 123'}).where('id','=',blocker).execute();
 assert.equal(hasPair(await duplicates(),blocker,String(createdRow.id)),false,'the approved «otro negocio» is not a duplicate');
 const twinA=await makeAccount({nombre:`Gemelo A ${word}`,telefono:'3447 711 222'}),twinB=await makeAccount({nombre:`Gemelo B ${word}`,telefono:'3447 711 222'});
 assert.equal(hasPair(await duplicates(),twinA,twinB),true,'a shared phone shows as a duplicate');
 const markPair=(user:TestUser,body:Record<string,unknown>)=>call<{ok:true;created:boolean}&ApiError>(notDuplicatesPOST,{user,path:'/_api/leads_duplicates',body});
 expectStatus(await markPair(seller,{accountIds:[twinA,twinB]}),403,'a seller cannot mark not duplicates');
 expectStatus(await markPair(admin,{accountIds:[twinA,twinA]}),400,'two different businesses');
 assert.equal(expectStatus(await markPair(admin,{accountIds:[twinB,twinA],reason:'  Sucursales  '}),200,'mark not duplicates').created,true);
 assert.equal(expectStatus(await markPair(admin,{accountIds:[twinA,twinB]}),200,'mark twice').created,false);
 assert.equal(hasPair(await duplicates(),twinA,twinB),false,'the reviewed pair is gone from Duplicados');
 const journaled=await db.selectFrom('crmCommercialJournal').select(['accountId','metadata']).where('action','=','business_not_duplicate').where('accountId','in',[twinA,twinB]).execute();
 assert.equal(journaled.length,2,'journaled once on each business');assert.equal((journaled[0]!.metadata as {reason:string}).reason,'Sucursales');
 await sql`UPDATE crm_accounts SET deleted_at=now() WHERE id=${twinB}`.execute(db);
 expectStatus(await markPair(admin,{accountIds:[twinA,twinB]}),409,'trashed business');
 // Rejected: «es el mismo»; nothing is created and the seller is told which business it is.
 const sameDraft={...draft,nombre:`Cab. Rio ${word}`,whatsapp:null,telefono:null};
 const sameOne=expectStatus(await request(third,{action:'create_new',requestKey:randomUUID(),reason:'   ',business:sameDraft}),200,'create_new third');
 assert.equal('reason' in ((await db.selectFrom('crmBusinessRequests').select('newBusiness').where('id','=',sameOne.id).executeTakeFirstOrThrow()).newBusiness as object),false,'a blank reason is not stored');
 expectStatus(await decide(admin,{action:'reject_request',requestId:sameOne.id}),200,'reject new_business');
 assert.equal((await db.selectFrom('crmAccounts').select('id').where('nombre','=',sameDraft.nombre).execute()).length,0,'nothing created');
 const sameNotice=await db.selectFrom('crmNotices').select(['title','body']).where('userEmail','=',third.email).where('kind','=','request_decided').orderBy('id','desc').executeTakeFirstOrThrow();
 assert.equal(sameNotice.title,`No se creó ${sameDraft.nombre}`);assert.equal(sameNotice.body,`Un admin revisó el pedido: es el mismo negocio que Cabañas del Río ${word} (H${blocker}).`);
 // A No contactar business with the same phone: no escape.
 const dncLine='3447 700 '+String(Date.now()).slice(-3);
 await makeAccount({nombre:`Silencio ${word}`,telefono:dncLine,doNotContact:true});
 assert.equal(expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),business:{...draft,nombre:`Otro ${word}`,whatsapp:null,telefono:dncLine}}),409,'dnc escape').code,'DO_NOT_CONTACT');
 // The «WhatsApp o celular» of the draft is checked too (any city).
 const dncMobile='3447 15 '+String(Date.now()).slice(-6);
 await makeAccount({nombre:`Silencio movil ${word}`,whatsapp:dncMobile,doNotContact:true});
 assert.equal(expectStatus(await request(seller,{action:'create_new',requestKey:randomUUID(),business:{...draft,nombre:`Otro movil ${word}`,ciudad:'Paraná',telefono:null,whatsapp:dncMobile}}),409,'dnc escape by whatsapp').code,'DO_NOT_CONTACT');
 // Migration 073 edge cases: the payload CHECK and the pending index still guard transfer/assign.
 const rejectsWith=async(code:string,run:()=>Promise<unknown>,label:string)=>{await assert.rejects(run,(error:{code?:string})=>error.code===code,label);};
 const insertRequest=(kind:string,payload:string|null,requester=seller.email)=>sql`INSERT INTO crm_business_requests(account_id,requester_email,kind,new_business) VALUES(${blocker},${requester},${kind},${payload}::text::jsonb) RETURNING id`.execute(db);
 await rejectsWith('23514',()=>insertRequest('new_business',null),'new_business without a draft');
 await rejectsWith('23514',()=>insertRequest('transfer','{"nombre":"X"}'),'transfer with a draft');
 await rejectsWith('23514',()=>insertRequest('new_business','"texto"'),'a draft must be an object');
 const pendingTransfer=(await insertRequest('transfer',null,third.email)).rows[0] as {id:string};
 await rejectsWith('23505',()=>insertRequest('assign',null,third.email),'a second pending transfer/assign of the same requester');
 await db.deleteFrom('crmBusinessRequests').where('id','=',String(pendingTransfer.id)).execute();
 console.log('business requests tests passed');
}finally{await finish();}
