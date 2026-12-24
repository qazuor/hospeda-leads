import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {call,db,expectStatus,finish,makeAccount,makeUser,type ApiError} from './spec111TestKit';
import {handle} from '../src/endpoints/analytics_GET';
import type {OutputType} from '../src/endpoints/analytics_GET.schema';
import {localDay} from '../src/helpers/workDates';

/** Spec 111 T-212: admin team statistics by business status and per seller, without stages or managements. */
try{
 const admin=await makeUser({role:'admin',tag:'analytics-admin'}),seller=await makeUser({role:'user',tag:'analytics-seller',displayName:'Ana Analytics'});
 const city='Ciudad analytics '+Date.now();
 const a1=await makeAccount({assignedUserEmail:seller.email,status:'interested',ciudad:city,telefono:'3447 400000'});
 const a2=await makeAccount({assignedUserEmail:seller.email,status:'sold_pending',ciudad:city,verified:false,doNotContact:true});
 await makeAccount({assignedUserEmail:seller.email,status:'client',ciudad:city,archived:true});
 const today=localDay();
 await sql`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,actor_email,how,outcome) VALUES(${a1},'call','Llamada',now(),${seller.email},'call','interested')`.execute(db);
 await sql`INSERT INTO crm_account_sales(account_id,seller_email,previous_status) VALUES(${a2},${seller.email},'interested')`.execute(db);
 await sql`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,status,completed_at) VALUES(${a1},'Hecha','followup',${seller.email},${today}::date,'completed',now()),(${a1},'Vencida','followup',${seller.email},'2020-01-01','pending',NULL)`.execute(db);
 expectStatus(await call<ApiError>(handle,{user:seller}),403,'seller');
 expectStatus(await call<ApiError>(handle,{user:admin,query:{stage:'x'}}),400,'unknown filter');
 const data=expectStatus(await call<OutputType&ApiError>(handle,{user:admin,query:{city}}),200,'analytics');
 assert(!('pipelineOpen' in data)&&!('lossReasons' in data),'No stages or loss reasons');
 assert.equal(data.total,2,'Archived businesses are not counted');assert.equal(data.unverified,1);assert.equal(data.doNotContact,1);assert.equal(data.withPhone,1);
 assert.deepEqual(data.byStatus.filter(b=>b.count>0),[{status:'interested',count:1},{status:'sold_pending',count:1}]);
 assert.deepEqual(data.byStatus.map(b=>b.status),['new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested']);
 const mine=data.sellers.find(s=>s.email===seller.email)!;
 assert.deepEqual({...mine,email:undefined},{email:undefined,name:'Ana Analytics',businesses:2,contacts:1,salesConfirmed:0,salesPending:1,salesTrial:0,tasksDone:1,tasksOverdue:1});
 const filtered=expectStatus(await call<OutputType&ApiError>(handle,{user:admin,query:{responsible:seller.email}}),200,'responsible');
 assert.deepEqual(filtered.sellers.map(s=>s.email),[seller.email]);assert.equal(filtered.sales.pending,1);assert.equal(filtered.contacts,1);
 console.log('Analytics: status snapshot, per-seller contacts, sales and tasks, filters and admin-only access passed');
}finally{await finish();}
