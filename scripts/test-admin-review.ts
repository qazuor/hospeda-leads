import assert from 'node:assert/strict';
import {get as queue,post as review} from '../src/endpoints/admin_review';
import type {MutationOutput,OutputType} from '../src/endpoints/admin_review.schema';
import {handle as changeStatus} from '../src/endpoints/business_status_POST';
import {handle as verification} from '../src/endpoints/business_verification_POST';
import {post as mutateRequests} from '../src/endpoints/business_requests';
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
 expectStatus(await act(seller,{action:'confirm_sale',saleId:sold.saleId}),403,'seller');
 expectStatus(await act(admin,{action:'confirm_sale',saleId:sold.saleId}),200,'confirm');
 assert.equal((await accountOf(soldAccount)).status,'client');
 const soldAgain=await makeAccount({assignedUserEmail:seller.email,status:'interested'});
 const second=expectStatus(await call<{saleId:string}>(changeStatus,{user:seller,body:{accountId:soldAgain,status:'sold_pending',expectedStatus:'interested'}}),200,'sold 2');
 expectStatus(await act(admin,{action:'reject_sale',saleId:second.saleId}),400,'reason required');
 expectStatus(await act(admin,{action:'reject_sale',saleId:second.saleId,reason:'Canceló'}),200,'reject');
 assert.equal((await accountOf(soldAgain)).status,'interested');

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

 // The resolved items leave the queue.
 const after=expectStatus(await load(admin),200,'queue after').items;
 assert.ok(!after.some(i=>(i.kind==='sale'&&(i.saleId===sold.saleId||i.saleId===second.saleId))||(i.kind==='request'&&i.requestId===request.id)||(i.kind==='not_exists'&&[gone,toArchive,toTrash].includes(i.account.id))));
 console.log('admin review tests passed');
}finally{await finish();}
