import assert from 'node:assert/strict';
import {get as queue,post as review} from '../src/endpoints/admin_review';
import type {MutationOutput,OutputType} from '../src/endpoints/admin_review.schema';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import {handle as verification} from '../src/endpoints/business_verification_POST';
import {post as mutateRequests} from '../src/endpoints/business_requests';
import {localDay} from '../src/helpers/workDates';
import {addDaysTo,dayText} from '../src/helpers/businessWorkflow';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-208: GET/POST /_api/admin/review («Para revisar»): sales, requests and «no existe» reports. */
const load=(user:TestUser)=>call<OutputType&ApiError>(queue,{user,path:'/_api/admin/review'});
const act=(user:TestUser,body:Record<string,unknown>)=>call<MutationOutput&ApiError>(review,{user,path:'/_api/admin/review',body});
const accountOf=async(id:string)=>db.selectFrom('crmAccounts').select(['status','archivedAt','deletedAt']).where('id','=',id).executeTakeFirstOrThrow();
const reportStatus=async(accountId:string)=>(await db.selectFrom('crmAccountReports').select('status').where('accountId','=',accountId).orderBy('id').execute()).map(r=>r.status);
try{
 const seller=await makeUser({role:'user',tag:'ar-seller',displayName:'Vendedora Revisión'}),holder=await makeUser({role:'user',tag:'ar-holder',displayName:'Dueña Actual'}),admin=await makeUser({role:'admin',tag:'ar-admin'});
 const soldAccount=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 const sold=expectStatus(await call<{saleId:string}>(changeStatus,{user:seller,body:{accountId:soldAccount,status:'sold_pending',expectedStatus:'interested'}}),200,'sold');
 const held=await makeAccount({assignedUserEmail:holder.email});
 const request=expectStatus(await call<{id:string}>(mutateRequests,{user:seller,body:{action:'create',accountId:held,kind:'transfer',requestKey:randomUUID()}}),200,'request');
 const gone=await makeAccount({assignedUserEmail:seller.email});
 expectStatus(await call(verification,{user:seller,body:{action:'report_not_exists',accountId:gone,note:'Ya no está'}}),200,'report');

 // Queue: admin only, the three kinds, names instead of emails.
 expectStatus(await load(seller),403,'seller queue');
 const items=expectStatus(await load(admin),200,'queue').items;
 const sale=items.find(i=>i.kind==='sale'&&i.saleId===sold.saleId);
 assert.equal(sale?.kind==='sale'&&sale.sellerName,'Vendedora Revisión');
 const req=items.find(i=>i.kind==='request'&&i.requestId===request.id);
 assert.equal(req?.kind==='request'&&req.ownerName,'Dueña Actual');assert.equal(req?.account.code,`H${held}`);
 const report=items.find(i=>i.kind==='not_exists'&&i.account.id===gone);
 assert.equal(report?.kind==='not_exists'&&report.note,'Ya no está');
 assert.ok(!JSON.stringify(items).includes(holder.email),'no emails in the queue');

 // Sale through the queue.
 // Owner decision N6: confirming cancels the business's pending contact tasks (the client follow-up stays).
 const pendingKinds=async(accountId:string)=>(await db.selectFrom('crmTasks').select(['kind','status']).where('accountId','=',accountId).where('deletedAt','is',null).orderBy('id').execute()).filter(t=>t.status==='pending').map(t=>t.kind);
 await db.insertInto('crmTasks').values({accountId:soldAccount,title:'Volver a llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay(),kind:'next_contact',origin:'automatic'}).execute();
 expectStatus(await act(seller,{action:'confirm_sale',saleId:sold.saleId}),403,'seller');
 expectStatus(await act(admin,{action:'confirm_sale',saleId:sold.saleId}),200,'confirm');
 assert.equal((await accountOf(soldAccount)).status,'client');
 assert.deepEqual(await pendingKinds(soldAccount),['sold_followup'],'confirm cancels the contact tasks, keeps the follow-up');
 const soldAgain=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 const second=expectStatus(await call<{saleId:string}>(changeStatus,{user:seller,body:{accountId:soldAgain,status:'sold_pending',expectedStatus:'interested'}}),200,'sold 2');
 // «Cancelar sus tareas»: admin only, idempotent, the sale stays pending.
 await db.insertInto('crmTasks').values({accountId:soldAgain,title:'Volver a llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay(),kind:'next_contact',origin:'automatic'}).execute();
 expectStatus(await act(seller,{action:'cancel_sale_tasks',saleId:second.saleId}),403,'seller cannot cancel tasks');
 assert.match(expectStatus(await act(admin,{action:'cancel_sale_tasks',saleId:second.saleId}),200,'cancel tasks').message??'',/1 tarea/);
 expectStatus(await act(admin,{action:'cancel_sale_tasks',saleId:second.saleId}),200,'cancel tasks again');
 assert.deepEqual(await pendingKinds(soldAgain),['sold_followup']);
 assert.equal((await db.selectFrom('crmAccountSales').select('status').where('id','=',second.saleId).executeTakeFirstOrThrow()).status,'pending','the sale stays pending');
 // Reject: reason required, «¿Cuándo retomar?» not in the past, task for the seller with the reason, notice with the day.
 const retakeOn=addDaysTo(localDay(),2);
 expectStatus(await act(admin,{action:'reject_sale',saleId:second.saleId,retakeOn}),400,'reason required');
 expectStatus(await act(admin,{action:'reject_sale',saleId:second.saleId,reason:'Canceló',retakeOn:addDaysTo(localDay(),-1)}),400,'past retake day');
 expectStatus(await act(admin,{action:'reject_sale',saleId:second.saleId,reason:'Canceló.',retakeOn}),200,'reject');
 assert.equal((await accountOf(soldAgain)).status,'interested');
 const retake=await db.selectFrom('crmTasks').select(['title','description','dueDate','assignedUserEmail','origin','status']).where('accountId','=',soldAgain).where('title','=','Retomar: el admin indicó que no aceptó').executeTakeFirstOrThrow();
 assert.deepEqual([retake.description,dayText(retake.dueDate),retake.assignedUserEmail,retake.origin,retake.status],['Motivo del admin: Canceló.',retakeOn,seller.email,'admin','pending']);
 const notice=await db.selectFrom('crmNotices').select('body').where('userEmail','=',seller.email).where('kind','=','sale_decided').orderBy('id','desc').executeTakeFirstOrThrow();
 assert.match(notice.body,/Retomar: el admin indicó que no aceptó» para el /);

 // Owner decision N7: the admin sets Cliente from the status menu; «Registrar la venta» is optional.
 const salesOf=async(accountId:string)=>db.selectFrom('crmAccountSales').select(['status','sellerEmail','decidedByEmail','previousStatus']).where('accountId','=',accountId).execute();
 const plain=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 expectStatus(await call(changeStatus,{user:admin,body:{accountId:plain,status:'client',expectedStatus:'contacted'}}),200,'client without sale');
 assert.equal((await accountOf(plain)).status,'client');assert.deepEqual(await salesOf(plain),[],'no sale row without «Registrar la venta»');
 const withSale=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 expectStatus(await call(changeStatus,{user:seller,body:{accountId:withSale,status:'client',expectedStatus:'interested',sale:{sellerEmail:seller.email}}}),403,'seller cannot set Cliente with a sale');
 expectStatus(await call(changeStatus,{user:admin,body:{accountId:withSale,status:'client',expectedStatus:'interested',sale:{sellerEmail:admin.email}}}),400,'an admin is not a seller');
 await db.insertInto('crmTasks').values({accountId:withSale,title:'Volver a llamar',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay(),kind:'next_contact',origin:'automatic'}).execute();
 expectStatus(await call(changeStatus,{user:admin,body:{accountId:withSale,status:'client',expectedStatus:'interested',sale:{sellerEmail:holder.email}}}),200,'client with sale');
 assert.deepEqual(await pendingKinds(withSale),[],'M-A: Cliente from the menu cancels the contact tasks, as a confirmed sale');
 assert.deepEqual(await salesOf(withSale),[{status:'confirmed',sellerEmail:holder.email,decidedByEmail:admin.email,previousStatus:'interested'}]);
 expectStatus(await call(changeStatus,{user:admin,body:{accountId:withSale,status:'client',expectedStatus:'interested',sale:{sellerEmail:holder.email}}}),409,'repeat is stale, no second sale');
 assert.equal((await salesOf(withSale)).length,1);

 // Request rejection without reason is allowed.
 expectStatus(await act(admin,{action:'reject_request',requestId:request.id}),200,'reject request');

 // Reports: dismiss keeps the business; archive / trash resolve every pending report.
 expectStatus(await act(admin,{action:'report_dismiss',reportId:report?.kind==='not_exists'?report.reportId:'0'}),200,'dismiss');
 assert.deepEqual(await reportStatus(gone),['dismissed']);assert.equal((await accountOf(gone)).archivedAt,null);
 const toArchive=await makeAccount({assignedUserEmail:seller.email});
 expectStatus(await call(verification,{user:seller,body:{action:'report_not_exists',accountId:toArchive}}),200,'report 2');
 const archiveId=(await db.selectFrom('crmAccountReports').select('id').where('accountId','=',toArchive).executeTakeFirstOrThrow()).id;
 expectStatus(await act(admin,{action:'report_archive',reportId:String(archiveId)}),200,'archive');
 assert.ok((await accountOf(toArchive)).archivedAt);assert.deepEqual(await reportStatus(toArchive),['archived']);
 const toTrash=await makeAccount({assignedUserEmail:seller.email});
 expectStatus(await call(verification,{user:seller,body:{action:'report_not_exists',accountId:toTrash}}),200,'report 3');
 const trashId=(await db.selectFrom('crmAccountReports').select('id').where('accountId','=',toTrash).executeTakeFirstOrThrow()).id;
 expectStatus(await act(admin,{action:'report_trash',reportId:String(trashId)}),400,'trash reason');
 expectStatus(await act(admin,{action:'report_trash',reportId:String(trashId),reason:'Cerró definitivamente'}),200,'trash');
 const trashed=await accountOf(toTrash);assert.ok(trashed.deletedAt);assert.deepEqual(await reportStatus(toTrash),['trashed']);
 assert.equal(expectStatus(await act(admin,{action:'report_dismiss',reportId:String(trashId)}),409,'decided').code,'REPORT_ALREADY_DECIDED');

 // Owner decision 2026-12-02: approving a transfer moves every pending task the previous responsible held (manual and admin-created too);
 // another person's task stays.
 const moving=await makeAccount({assignedUserEmail:holder.email});
 const taskIds=await db.insertInto('crmTasks').values([
  {accountId:moving,title:'Manual de la dueña',typeId:'followup',assignedUserEmail:holder.email,dueDate:localDay(),kind:'manual',origin:'self'},
  {accountId:moving,title:'Del admin para la dueña',typeId:'followup',assignedUserEmail:holder.email,dueDate:localDay(),kind:'manual',origin:'admin'},
  {accountId:moving,title:'Automática',typeId:'followup',assignedUserEmail:holder.email,dueDate:localDay(),kind:'next_contact',origin:'automatic'},
  {accountId:moving,title:'Propia del admin',typeId:'followup',assignedUserEmail:admin.email,dueDate:localDay(),kind:'manual',origin:'admin'},
 ]).returning('id').execute();
 const transfer=expectStatus(await call<{id:string}>(mutateRequests,{user:seller,body:{action:'create',accountId:moving,kind:'transfer',requestKey:randomUUID()}}),200,'transfer request');
 expectStatus(await act(admin,{action:'approve_request',requestId:transfer.id}),200,'approve transfer');
 assert.deepEqual((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','in',taskIds.map(t=>String(t.id))).orderBy('id').execute()).map(t=>t.assignedUserEmail),[seller.email,seller.email,seller.email,admin.email]);

 // Referral cards (owner decision 2026-12-02): mode on the card, close / give back and switch from the queue; sellers are refused.
 const helped=await makeAccount({assignedUserEmail:seller.email});
 await db.updateTable('crmAccounts').set({referredToLeandro:true,referralMode:'help',referredOriginalOwnerEmail:seller.email}).where('id','=',helped).execute();
 const helpTask=await db.insertInto('crmTasks').values({accountId:helped,title:'Seguir',typeId:'followup',assignedUserEmail:seller.email,dueDate:localDay(),kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 let card=expectStatus(await load(admin),200,'queue referral').items.find(i=>i.kind==='referral'&&i.account.id===helped);
 assert.equal(card?.kind==='referral'&&card.mode,'help');assert.equal(card?.kind==='referral'&&card.sellerName,'Vendedora Revisión');
 expectStatus(await act(seller,{action:'referral_end',accountId:helped}),403,'seller cannot close');
 expectStatus(await act(admin,{action:'referral_mode',accountId:helped,mode:'handover'}),200,'switch to handover');
 const helpedRow=async()=>db.selectFrom('crmAccounts').select(['referredToLeandro','referralMode','assignedUserEmail']).where('id','=',helped).executeTakeFirstOrThrow();
 assert.deepEqual(await helpedRow(),{referredToLeandro:true,referralMode:'handover',assignedUserEmail:admin.email});
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(helpTask.id)).executeTakeFirstOrThrow()).assignedUserEmail,admin.email);
 card=expectStatus(await load(admin),200,'queue handover').items.find(i=>i.kind==='referral'&&i.account.id===helped);
 assert.equal(card?.kind==='referral'&&card.mode,'handover');
 expectStatus(await act(admin,{action:'referral_end',accountId:helped}),200,'give back');
 assert.deepEqual(await helpedRow(),{referredToLeandro:false,referralMode:null,assignedUserEmail:seller.email});
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',String(helpTask.id)).executeTakeFirstOrThrow()).assignedUserEmail,seller.email);
 assert.equal(expectStatus(await act(admin,{action:'referral_end',accountId:helped}),409,'not referred').code,'NOT_REFERRED');
 assert.ok(!expectStatus(await load(admin),200,'queue after give back').items.some(i=>i.kind==='referral'&&i.account.id===helped));

 // Review fix: sales and requests of trashed or merged businesses leave the queue.
 const deadSale=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 const deadSold=expectStatus(await call<{saleId:string}>(changeStatus,{user:seller,body:{accountId:deadSale,status:'sold_pending',expectedStatus:'interested'}}),200,'sold dead');
 const deadReq=await makeAccount({assignedUserEmail:holder.email});
 const deadRequest=expectStatus(await call<{id:string}>(mutateRequests,{user:seller,body:{action:'create',accountId:deadReq,kind:'transfer',requestKey:randomUUID()}}),200,'request dead');
 const survivor=await makeAccount({assignedUserEmail:holder.email});
 await db.updateTable('crmAccounts').set({deletedAt:new Date()}).where('id','=',deadSale).execute();
 await db.updateTable('crmAccounts').set({mergedIntoId:survivor}).where('id','=',deadReq).execute();
 const live=expectStatus(await load(admin),200,'queue without dead businesses').items;
 assert.ok(!live.some(i=>(i.kind==='sale'&&i.saleId===deadSold.saleId)||(i.kind==='request'&&i.requestId===deadRequest.id)),'trashed / merged businesses leave «Para revisar»');

 // The resolved items leave the queue.
 const after=expectStatus(await load(admin),200,'queue after').items;
 assert.ok(!after.some(i=>(i.kind==='sale'&&(i.saleId===sold.saleId||i.saleId===second.saleId))||(i.kind==='request'&&i.requestId===request.id)||(i.kind==='not_exists'&&[gone,toArchive,toTrash].includes(i.account.id))));
 console.log('admin review tests passed');
}finally{await finish();}
