import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {call,db,finish,makeAccount,makeUser,randomUUID,type ApiError,type TestUser} from './spec111TestKit';
import {handle} from '../src/endpoints/my_stats_GET';
import type {OutputType} from '../src/endpoints/my_stats_GET.schema';

/**
 * Spec 111 T-212: «Mis estadísticas» without managements. Sales by `sold_at` (pending, confirmed, rejected), «No le interesa» changes
 * from the journal, confirmed sales in the series, contacts = registered communications + sent messages + captured incoming messages,
 * first contact per business, Argentine period boundaries, snapshot rules (archived, merged, trashed) and the admin-only `user` view.
 */

const from='2026-01-01',to='2026-01-31',period={from,to};
const read=async(user:TestUser,query:Record<string,string>=period)=>{const result=await call<OutputType&ApiError>(handle,{user,query});return {...result,text:JSON.stringify(result.data)};};
const communication=(accountId:string,actor:string,at:string,outcome='talked')=>sql`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,actor_email,how,outcome) VALUES(${accountId},'call','Llamada',${at}::timestamptz,${actor},'call',${outcome})`.execute(db);
const message=(accountId:string,owner:string,status:string,completed:string)=>sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,created_at,completed_at) VALUES(${randomUUID()},${accountId},${accountId},'whatsapp','fixture@example.com',${owner},${status},'2025-12-01T15:00:00Z',${completed}::timestamptz)`.execute(db);
const inbound=(accountId:string,captured:string,at:string,automatic:boolean)=>sql`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,match_method,from_address,received_at,status,source,captured_by_email,is_automatic) VALUES(${randomUUID()},'whatsapp',${'stats-'+randomUUID()},${accountId},'manual','+5493440000000',${at}::timestamptz,'registered','userscript',${captured},${automatic})`.execute(db);
const sale=(accountId:string,seller:string,status:'pending'|'confirmed'|'rejected',soldAt:string)=>sql`INSERT INTO crm_account_sales(account_id,seller_email,sold_at,previous_status,status,decided_at,reject_reason) VALUES(${accountId},${seller},${soldAt}::timestamptz,'interested',${status},${status==='pending'?null:soldAt}::timestamptz,${status==='rejected'?'No pagó':null})`.execute(db);
const journal=(accountId:string,actor:string,status:string,at:string)=>sql`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata,created_at) VALUES(${accountId},'business_status_changed',${actor},'x',${JSON.stringify({before:{status:'contacted'},after:{status},origin:'communication'})}::text::jsonb,${at}::timestamptz)`.execute(db);

try{
 const a=await makeUser({role:'user',tag:'stats-a',displayName:'Seller A'}),b=await makeUser({role:'user',tag:'stats-b',displayName:'Seller B'}),admin=await makeUser({role:'admin',tag:'stats-admin'});
 assert.equal((await handle(new Request(`http://localhost/_api/my_stats?from=${from}&to=${to}`))).status,401);
 // Snapshot: active (No contactar), archived, merged and trashed businesses of A; only live ones are counted.
 const active=await makeAccount({assignedUserEmail:a.email,status:'interested',doNotContact:true});
 const second=await makeAccount({assignedUserEmail:a.email,status:'new'});
 const archived=await makeAccount({assignedUserEmail:a.email,archived:true});
 const merged=await makeAccount({assignedUserEmail:a.email}),trashed=await makeAccount({assignedUserEmail:a.email});
 const bBiz=await makeAccount({assignedUserEmail:b.email,status:'contacted'});
 // Contacts of A in January: 2 communications (one «No atendió»), 1 sent message (a draft and an opened one are not evidence), 1 human inbound (automatic is not).
 await communication(active,a.email,'2026-01-10T15:00:00Z');await communication(second,a.email,'2026-01-11T15:00:00Z','no_answer');
 await communication(active,a.email,'2026-02-01T03:30:00Z');// 00:30 ART Feb 1: outside.
 await communication(trashed,a.email,'2026-01-12T15:00:00Z');// Trashed business: dropped.
 await message(active,a.email,'manual_sent','2026-01-20T15:00:00Z');await message(active,a.email,'draft','2026-01-21T15:00:00Z');await message(active,a.email,'whatsapp_opened','2026-01-22T15:00:00Z');
 await message(second,a.email,'replied','2026-01-31T02:30:00Z');// 23:30 ART Jan 30: inside, on the 30th.
 await inbound(second,a.email,'2026-01-23T15:00:00Z',false);await inbound(second,a.email,'2026-01-24T15:00:00Z',true);
 await communication(bBiz,b.email,'2026-01-15T15:00:00Z');
 // Sales by sold_at: A has one of each in January and a confirmed one in February.
 const s1=await makeAccount({assignedUserEmail:a.email,status:'client'}),s2=await makeAccount({assignedUserEmail:a.email,status:'sold_pending'}),s3=await makeAccount({assignedUserEmail:a.email,status:'interested'}),s4=await makeAccount({assignedUserEmail:a.email,status:'client'});
 await sale(s1,a.email,'confirmed','2026-01-15T15:00:00Z');await sale(s2,a.email,'pending','2026-01-16T15:00:00Z');await sale(s3,a.email,'rejected','2026-01-17T15:00:00Z');await sale(s4,a.email,'confirmed','2026-02-02T15:00:00Z');
 await sale(bBiz,b.email,'confirmed','2026-01-18T15:00:00Z');// Credited, but the business never became Cliente: not a sale.
 // Owner decision 2026-12-24: during the trial it is counted apart; a client that left later is still a sale.
 const onTrial=await makeAccount({assignedUserEmail:b.email,status:'trial'}),left=await makeAccount({assignedUserEmail:b.email,status:'interested'});
 await sale(onTrial,b.email,'confirmed','2026-01-18T15:00:00Z');await sale(left,b.email,'confirmed','2026-01-18T15:00:00Z');await journal(left,b.email,'client','2026-01-25T15:00:00Z');
 // Accepted twice (the first trial ended without paying) and paid once: one sale.
 const again=await makeAccount({assignedUserEmail:b.email,status:'client'});await sale(again,b.email,'confirmed','2026-01-08T15:00:00Z');await sale(again,b.email,'confirmed','2026-01-20T15:00:00Z');await journal(again,b.email,'client','2026-01-28T15:00:00Z');
 // «No le interesa» changes made by A in January (B's change and a change to another status do not count).
 await journal(second,a.email,'not_interested','2026-01-19T15:00:00Z');await journal(second,a.email,'interested','2026-01-20T15:00:00Z');await journal(bBiz,b.email,'not_interested','2026-01-19T15:00:00Z');
 // Tasks: one completed in the period, one overdue general task, one completed outside.
 await sql`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,status,completed_at) VALUES(${active},'Hecha','followup',${a.email},'2026-01-31','completed','2026-02-01T02:30:00Z'),(${active},'Fuera','followup',${a.email},'2026-02-01','completed','2026-02-01T03:30:00Z'),(NULL,'General vencida','followup',${a.email},'2020-01-01','pending',NULL)`.execute(db);
 await sql`UPDATE crm_accounts SET archived_at=now() WHERE id=${archived}`.execute(db);await sql`UPDATE crm_accounts SET merged_into_id=${active},merged_at=now() WHERE id=${merged}`.execute(db);await sql`UPDATE crm_accounts SET deleted_at=now() WHERE id=${trashed}`.execute(db);
 // First contact: a business of B created on Jan 5, first reached (by anyone) on Jan 7 → 2 days.
 const fresh=await makeAccount({assignedUserEmail:b.email});await sql`UPDATE crm_accounts SET created_at='2026-01-05T15:00:00Z' WHERE id=${fresh}`.execute(db);
 await communication(fresh,a.email,'2026-01-07T15:00:00Z');

 // Smoke 2 + owner decision 2026-12-02: a business A asked the admin help for stays in A's «Mis negocios» (list, Inicio and here), as one
 // scope; one A handed over to the admin leaves her numbers.
 const referred=await makeAccount({assignedUserEmail:a.email,status:'client'});await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='help',referred_original_owner_email=${a.email} WHERE id=${referred}`.execute(db);
 const handedOver=await makeAccount({assignedUserEmail:admin.email,status:'client'});await sql`UPDATE crm_accounts SET referred_to_leandro=true,referral_mode='handover',referred_original_owner_email=${a.email} WHERE id=${handedOver}`.execute(db);

 // Validation.
 for(const query of [{...period,responsible:b.email},{...period,extra:'x'},{from:'2026-02-01',to:'2026-01-01'},{from:'2025-01-01',to:'2026-01-02'},{from:'2026-02-30',to:'2026-03-01'}])assert.equal((await read(a,query)).status,400,JSON.stringify(query));
 const ar=await read(a),br=await read(b);assert.equal(ar.status,200);assert.equal(br.status,200);
 assert(!ar.text.includes(b.email)&&!br.text.includes(a.email),'Each seller sees only her numbers');
 const aBody=ar.data,bBody=br.data;
 assert(!('managements' in aBody),'No management metrics');
 assert.deepEqual(aBody.sales,{pending:1,trial:0,confirmed:1,rejected:1});
 assert.equal(aBody.notInterested,1);
 // A: 2 communications + 1 on B's fresh business + 2 sent messages + 1 inbound = 6 events over 3 businesses.
 assert.deepEqual(aBody.contacts,{events:6,businesses:3,firstContactAverageDays:null,firstContactSamples:0});
 assert.equal(aBody.series.points.reduce((n,p)=>n+p.contacts,0),6);
 assert.equal(aBody.series.points.find(p=>p.period==='2026-01-30')?.contacts,1,'23:30 ART is the same Argentine day');
 assert.equal(aBody.series.points.find(p=>p.period==='2026-01-15')?.won,1);assert.equal(aBody.series.points.reduce((n,p)=>n+p.won,0),1,'Only confirmed sales of the period');
 assert.equal(aBody.businesses.total,7,'Live, non-archived businesses (2 + 4 with sales + 1 in «Pedir ayuda»; the handed-over one is the admin\'s)');assert.equal(aBody.businesses.byStatus.find(r=>r.status==='client')?.count,3,'The referred Cliente counts like on Inicio');assert.equal(aBody.businesses.doNotContact,1);
 assert.deepEqual(aBody.work.completed,1);assert(aBody.work.overdue>=1,'General tasks count');
 assert.deepEqual(bBody.sales,{pending:0,trial:1,confirmed:2,rejected:2});assert.equal(bBody.notInterested,1);
 assert.deepEqual(bBody.contacts,{events:1,businesses:1,firstContactAverageDays:2,firstContactSamples:1});
 // Admin view of another user equals that user's own view; sellers cannot ask for someone else; unknown or inactive users are refused.
 for(const [seller,own] of [[a,ar],[b,br]] as const){const viewed=await read(admin,{...period,user:String(seller.id)});assert.equal(viewed.status,200);assert.equal(viewed.text,own.text);}
 for(const user of [String(b.id),'abc','0','2147483648',String(a.id)])assert.equal((await read(a,{...period,user})).status,403);
 const inactive=await makeUser({role:'user',tag:'stats-inactive'});await sql`UPDATE users SET deactivated_at=now() WHERE id=${inactive.id}`.execute(db);
 for(const user of [String(inactive.id),'999999999','abc'])assert.equal((await read(admin,{...period,user})).status,400);
 const long=await read(a,{from:'2026-01-01',to:'2026-03-11'});assert.equal(long.data.series.granularity,'week');
 console.log('My statistics: sales by sold_at, No le interesa changes, contacts without managements, first contact, Argentine boundaries, snapshot rules and admin view passed');
}finally{await finish();}
