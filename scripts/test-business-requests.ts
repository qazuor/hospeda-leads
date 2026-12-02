import assert from 'node:assert/strict';
import {get as listRequests,post as mutateRequests} from '../src/endpoints/business_requests';
import type {MutationOutput,OutputType} from '../src/endpoints/business_requests.schema';
import {post as review} from '../src/endpoints/admin_review';
import {post as commercial} from '../src/endpoints/commercial';
import {REQUEST_NOT_APPLICABLE} from '../src/helpers/businessRequests';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';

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
 console.log('business requests tests passed');
}finally{await finish();}
