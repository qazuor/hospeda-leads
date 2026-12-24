import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {handle as communicate} from '../src/endpoints/business_communication_POST';
import type {OutputType} from '../src/endpoints/business_communication_POST.schema';
import {localDay} from '../src/helpers/workDates';
import {addDaysTo} from '../src/helpers/businessWorkflow';
import {RESOLVED_ON_REGISTER} from '../src/helpers/communicationOutcome';
import {get as communicationDetail} from '../src/endpoints/communication';
import type {CommunicationDetail} from '../src/endpoints/communication.schema';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';

/** Spec 111 T-201: POST /_api/business/communication (HU-01, D4, D5). */
const today=localDay();
const register=(user:TestUser,body:Record<string,unknown>)=>call<OutputType&ApiError>(communicate,{user,path:'/_api/business/communication',body:{requestKey:randomUUID(),...body}});
try{
 const seller=await makeUser({role:'user',tag:'rc-seller'}),other=await makeUser({role:'user',tag:'rc-other'}),admin=await makeUser({role:'admin',tag:'rc-admin'});

 // «No atendió» on an unverified new business: no status change, streak 1, not verified, «Volver a llamar» tomorrow.
 const fresh=await makeAccount({assignedUserEmail:seller.email,verified:false});
 const first=expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'no_answer',next:{kind:'preset',choice:'tomorrow'}}),200,'no answer');
 assert.equal(first.status,'contacted');assert.equal(first.noAnswerStreak,1);assert.equal(first.verified,false);
 assert.equal(first.createdTask?.title,'Volver a llamar');assert.equal(first.createdTask?.dueDate,addDaysTo(today,1));
 const second=expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'no_answer',next:{kind:'preset',choice:'in_2_days'}}),200,'second no answer');
 assert.equal(second.noAnswerStreak,2);assert.deepEqual(second.closedTaskIds,[first.createdTask!.id],'the previous next_contact task is resolved');
 const closed=await db.selectFrom('crmTasks').select(['status','result']).where('id','=',first.createdTask!.id).executeTakeFirstOrThrow();
 assert.equal(closed.status,'completed');assert.equal(closed.result,RESOLVED_ON_REGISTER);

 // Owner decision 2026-12-02: the registrations feed «Contacto reciente» of the composer, newest first, with no user names or emails.
 { const read=async(user:TestUser)=>expectStatus(await call<CommunicationDetail&ApiError>(communicationDetail,{user,path:'/_api/communication',query:{accountId:fresh}}),200,'communication detail');
   const mine=await read(seller);
   assert.equal(mine.recentActivities?.length,2);assert.deepEqual(mine.recentActivities!.map(a=>[a.how,a.outcome,a.byViewer]),[['call','no_answer',true],['call','no_answer',true]]);
   const theirs=await read(admin);assert.ok(theirs.recentActivities!.every(a=>a.byViewer===false));
   assert.ok(!JSON.stringify(mine.recentActivities).includes('@'),'no emails in the recent registrations');
   await sql`UPDATE crm_activities SET occurred_at=now()-interval '30 days' WHERE account_id=${fresh}`.execute(db);
   assert.equal((await read(seller)).recentActivities?.length,0,'outside recentContactHours they no longer count');
   await sql`UPDATE crm_activities SET occurred_at=now() WHERE account_id=${fresh}`.execute(db); }

 // «Hablamos» moves Contactado (the unanswered calls) → En conversación, verifies, resets the streak and records the origin in the journal.
 const talked=expectStatus(await register(seller,{accountId:fresh,how:'whatsapp',outcome:'talked',next:{kind:'preset',choice:'in_1_week'},note:'Le pasé precios'}),200,'talked');
 assert.equal(talked.status,'in_conversation');assert.equal(talked.previousStatus,'contacted');assert.equal(talked.verified,true);assert.equal(talked.noAnswerStreak,0);
 assert.equal(talked.createdTask?.title,'Volver a contactar');
 const journal=(await sql<{origin:string;cause:string}>`SELECT metadata->>'origin' AS origin,metadata->>'cause' AS cause FROM crm_commercial_journal WHERE account_id=${fresh} AND action='business_status_changed' ORDER BY id DESC LIMIT 1`.execute(db)).rows[0];
 assert.equal(journal?.origin,'communication');assert.match(journal?.cause??'',/^communication:\d+$/);
 const activity=await db.selectFrom('crmActivities').select(['how','outcome','notes','typeId','title']).where('accountId','=',fresh).orderBy('id','desc').executeTakeFirstOrThrow();
 assert.deepEqual([activity.how,activity.outcome,activity.notes,activity.typeId,activity.title],['whatsapp','talked','Le pasé precios','message','WhatsApp · Hablamos']);

 // Owner decision N16: Instagram is a «¿Cómo fue?» answer (migration 076); it is a message activity on the `social` channel, like
 // every other Instagram activity (review: one channel value).
 const igAccount=await makeAccount({assignedUserEmail:seller.email,verified:false});
 const ig=expectStatus(await register(seller,{accountId:igAccount,how:'instagram',outcome:'no_answer',next:{kind:'preset',choice:'tomorrow'}}),200,'instagram');
 assert.equal(ig.status,'contacted');assert.equal(ig.verified,false,'«No atendió» by Instagram does not verify the business');assert.equal(ig.createdTask?.title,'Volver a escribir por Instagram');
 const igActivity=await db.selectFrom('crmActivities').select(['how','channel','typeId','title']).where('accountId','=',igAccount).orderBy('id','desc').executeTakeFirstOrThrow();
 assert.deepEqual([igActivity.how,igActivity.channel,igActivity.typeId,igActivity.title],['instagram','social','message','Instagram · No atendió']);
 expectStatus(await register(seller,{accountId:igAccount,how:'telegram',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),400,'unknown how');

 // Idempotency: the same requestKey returns the original result without writing again; another user reusing it gets 409.
 const key=randomUUID();
 const interested=expectStatus(await register(seller,{accountId:fresh,requestKey:key,how:'in_person',outcome:'interested',next:{kind:'preset',choice:'in_3_days'}}),200,'interested');
 const replay=expectStatus(await register(seller,{accountId:fresh,requestKey:key,how:'in_person',outcome:'interested',next:{kind:'preset',choice:'in_3_days'}}),200,'replay');
 assert.deepEqual({...replay,createdTask:replay.createdTask},{...interested,createdTask:interested.createdTask},'a retry returns the same result');
 assert.equal(Number((await db.selectFrom('crmActivities').select(eb=>eb.fn.countAll<string>().as('n')).where('requestKey','=',key).executeTakeFirstOrThrow()).n),1);
 assert.equal(Number((await db.selectFrom('crmTasks').select(eb=>eb.fn.countAll<string>().as('n')).where('requestKey','=',key).executeTakeFirstOrThrow()).n),1);
 assert.equal(expectStatus(await register(admin,{accountId:fresh,requestKey:key,how:'in_person',outcome:'interested',next:{kind:'preset',choice:'in_3_days'}}),409,'key reused').code,'REQUEST_KEY_REUSED');

 // expectedStatus mismatch → 409 STATUS_CHANGED; past date → 400 PAST_DATE.
 assert.equal(expectStatus(await register(seller,{accountId:fresh,expectedStatus:'new',how:'call',outcome:'talked',next:{kind:'preset',choice:'in_3_days'}}),409,'stale').code,'STATUS_CHANGED');
 assert.equal(expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'talked',next:{kind:'date',date:addDaysTo(today,-1)}}),400,'past').code,'PAST_DATE');

 // Aceptó: sold_pending, pending sale and «Preguntarle cómo le va» at +7; a second Aceptó is not allowed from sold_pending.
 // Owner decision N6: «Aceptó» keeps the business's pending contact tasks while the sale waits for the admin.
 const contactTasks=async()=>(await db.selectFrom('crmTasks').select('id').where('accountId','=',fresh).where('status','=','pending').where('kind','in',['next_contact','retake']).orderBy('id').execute()).map(t=>String(t.id));
 const beforeSold=await contactTasks();assert.ok(beforeSold.length>0,'the business has a pending contact task before Aceptó');
 const sold=expectStatus(await register(seller,{accountId:fresh,how:'in_person',outcome:'sold',next:{kind:'none'}}),200,'sold');
 assert.deepEqual(await contactTasks(),beforeSold,'Aceptó keeps the pending tasks');
 assert.equal(sold.status,'sold_pending');assert.ok(sold.saleId);assert.equal(sold.createdTask?.title,'Preguntarle cómo le va');assert.equal(sold.createdTask?.dueDate,addDaysTo(today,7));
 const sale=await db.selectFrom('crmAccountSales').select(['status','previousStatus','sellerEmail']).where('id','=',sold.saleId!).executeTakeFirstOrThrow();
 assert.deepEqual([sale.status,sale.previousStatus,sale.sellerEmail],['pending','interested',seller.email]);
 assert.equal(expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'interested',next:{kind:'preset',choice:'tomorrow'}}),409,'locked').code,'OUTCOME_NOT_ALLOWED');
 expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),200,'talked while sold pending');

 // No le interesa + «Nunca»: no task; with a date: «Retomar contacto».
 const lost=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 const never=expectStatus(await register(seller,{accountId:lost,how:'call',outcome:'not_interested',next:{kind:'never'}}),200,'never');
 assert.equal(never.status,'not_interested');assert.equal(never.createdTask,null);
 const later=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 const retake=expectStatus(await register(seller,{accountId:later,how:'call',outcome:'not_interested',next:{kind:'preset',choice:'in_3_months'}}),200,'retake');
 const retakeTask=await db.selectFrom('crmTasks').select(['kind','origin','assignedUserEmail']).where('id','=',retake.createdTask!.id).executeTakeFirstOrThrow();
 assert.deepEqual([retakeTask.kind,retakeTask.origin,retakeTask.assignedUserEmail],['retake','automatic',seller.email]);

 // fromTaskId closes that task; a task of another business → 400 TASK_MISMATCH.
 const withTask=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 const manual=await db.insertInto('crmTasks').values({accountId:withTask,title:'Llamar al dueño',typeId:'followup',assignedUserEmail:seller.email,dueDate:today,kind:'manual',origin:'self'}).returning('id').executeTakeFirstOrThrow();
 const fromTask=expectStatus(await register(seller,{accountId:withTask,fromTaskId:String(manual.id),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),200,'from task');
 assert.ok(fromTask.closedTaskIds.includes(String(manual.id)));
 assert.equal(expectStatus(await register(seller,{accountId:fresh,fromTaskId:String(manual.id),how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),400,'mismatch').code,'TASK_MISMATCH');

 // Unassigned business registered by an admin: the task goes to whoever registers.
 const orphan=await makeAccount({assignedUserEmail:null});
 const adminResult=expectStatus(await register(admin,{accountId:orphan,how:'other',outcome:'talked',next:{kind:'preset',choice:'in_3_days'}}),200,'admin unassigned');
 assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',adminResult.createdTask!.id).executeTakeFirstOrThrow()).assignedUserEmail,admin.email);

 // Permissions: another seller 403; No contactar 403 with DO_NOT_CONTACT_READ_ONLY and nothing saved; missing business 404.
 expectStatus(await register(other,{accountId:fresh,how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),403,'other seller');
 const dnc=await makeAccount({assignedUserEmail:seller.email,doNotContact:true});
 assert.equal(expectStatus(await register(seller,{accountId:dnc,how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),403,'dnc').code,'DO_NOT_CONTACT_READ_ONLY');
 assert.equal(Number((await db.selectFrom('crmActivities').select(eb=>eb.fn.countAll<string>().as('n')).where('accountId','=',dnc).executeTakeFirstOrThrow()).n),0);
 expectStatus(await register(seller,{accountId:'999999999',how:'call',outcome:'talked',next:{kind:'preset',choice:'in_1_week'}}),404,'missing');
 // Schema: «Nunca» only with No le interesa.
 expectStatus(await register(seller,{accountId:fresh,how:'call',outcome:'talked',next:{kind:'never'}}),400,'invalid next');
 console.log('register communication tests passed');
}finally{await finish();}
