import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import superjson from 'superjson';
import {sql} from 'kysely';
import {db} from '../src/helpers/db';
import {setServerSession} from '../src/helpers/getSetServerSession';
import {get,post} from '../src/endpoints/business_reassignment';

assert.equal(process.env.CRM_TEST_DATABASE,'1','Use disposable test database');
const suffix=randomUUID(),adminEmail=`rebalance-admin-${suffix}@example.com`,sellerEmail=`rebalance-seller-${suffix}@example.com`;
const admin=await db.insertInto('users').values({email:adminEmail,displayName:'Rebalance admin',role:'admin'}).returningAll().executeTakeFirstOrThrow();
const seller=await db.insertInto('users').values({email:sellerEmail,displayName:'Rebalance seller',role:'user'}).returningAll().executeTakeFirstOrThrow();
await db.insertInto('userPasswords').values([{userId:admin.id,passwordHash:'test-only'},{userId:seller.id,passwordHash:'test-only'}]).execute();// B-7: an active responsible accepted the invitation (has a password).
const extraUserIds:number[]=[];const accounts:string[]=[],groups:string[]=[],taskIds:string[]=[];
let assignmentSnapshot:{id:string;assignedUserEmail:string|null}[]=[];
async function cookieFor(userId:number,email:string){const id=`${email}-${randomUUID()}`;await db.insertInto('sessions').values({id,userId,expiresAt:new Date(Date.now()+3600000)}).execute();const response=new Response();await setServerSession(response,{id,createdAt:Date.now(),lastAccessed:Date.now()});return response.headers.get('set-cookie')!.split(';')[0]!;}
const adminCookie=await cookieFor(admin.id,adminEmail),sellerCookie=await cookieFor(seller.id,sellerEmail);
const request=(cookie:string)=>new Request('http://localhost/_api/business_reassignment',{headers:{Cookie:cookie}});
const postPlan=(cookie:string,fingerprint:string,recipients?:string[])=>post(new Request('http://localhost/_api/business_reassignment',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:superjson.stringify({fingerprint,...(recipients?{recipients}:{})})}));
const previewFor=(cookie:string,recipients:string[])=>get(new Request(`http://localhost/_api/business_reassignment?recipients=${encodeURIComponent(recipients.join(','))}`,{headers:{Cookie:cookie}}));
const readPlan=async(cookie:string)=>superjson.parse(await(await get(request(cookie))).text()) as {fingerprint:string;moves:{accountId:string;toEmail:string;groupId:string|null}[];groups:{groupId:string;accountIds:string[]}[];users:{email:string}[];candidates:{email:string}[]};
try{
 assignmentSnapshot=await db.selectFrom('crmAccounts').select(['id','assignedUserEmail']).execute().then(rows=>rows.filter(row=>!accounts.includes(String(row.id))).map(row=>({id:String(row.id),assignedUserEmail:row.assignedUserEmail})));
 const first=await db.insertInto('crmAccounts').values({nombre:`Rebalance pair A ${suffix}`,status:'new',assignedUserEmail:adminEmail}).returning('id').executeTakeFirstOrThrow();accounts.push(String(first.id));
 const second=await db.insertInto('crmAccounts').values({nombre:`Rebalance pair B ${suffix}`,status:'new',assignedUserEmail:adminEmail}).returning('id').executeTakeFirstOrThrow();accounts.push(String(second.id));
 const third=await db.insertInto('crmAccounts').values({nombre:`Rebalance added ${suffix}`,status:'new',assignedUserEmail:adminEmail}).returning('id').executeTakeFirstOrThrow();accounts.push(String(third.id));
 const group=await db.insertInto('crmAccountSellerGroups').values({createdBy:adminEmail,note:'Integration fixture'}).returning('id').executeTakeFirstOrThrow();groups.push(String(group.id));
 await db.insertInto('crmAccountSellerGroupMembers').values(accounts.slice(0,2).map(accountId=>({groupId:String(group.id),accountId,addedBy:adminEmail}))).execute();
 let plan=await readPlan(adminCookie);assert.ok(plan.groups.some(item=>item.groupId===String(group.id)),'GET returns linked group');
 const stale=plan.fingerprint;await db.updateTable('crmAccounts').set({status:'contacted'}).where('id','=',accounts[0]!).execute();const beforeStalePost=await db.selectFrom('crmAccounts').select(['id','assignedUserEmail','updatedAt']).where('id','in',accounts.slice(0,2)).orderBy('id').execute();
 const staleResponse=await postPlan(adminCookie,stale);assert.equal(staleResponse.status,400,'Stale fingerprint is rejected');const afterStalePost=await db.selectFrom('crmAccounts').select(['id','assignedUserEmail','updatedAt']).where('id','in',accounts.slice(0,2)).orderBy('id').execute();assert.deepEqual(afterStalePost,beforeStalePost,'Stale plan changes no account state');assert.equal(await db.selectFrom('crmCommercialJournal').select('id').where('accountId','in',accounts.slice(0,2)).where('action','=','business_assignment_rebalanced').execute().then(rows=>rows.length),0,'Stale plan writes no reassignment journal rows');
 await db.updateTable('crmAccounts').set({status:'new'}).where('id','=',accounts[0]!).execute();plan=await readPlan(adminCookie);
 const pairMoves=plan.moves.filter(move=>move.groupId===String(group.id));assert.equal(pairMoves.length,2,'Both linked members are included in the plan');
 // Owner decision 2026-12-02: redistribution moves every pending task the previous responsible held (manual and admin-created too).
 const otherEmail=`rebalance-other-${suffix}@example.com`;await db.insertInto('users').values({email:otherEmail,displayName:'Rebalance other',role:'user'}).execute();
 const tasks=await db.insertInto('crmTasks').values([
  {accountId:accounts[0]!,title:'Manual',typeId:'followup',assignedUserEmail:adminEmail,dueDate:'2099-01-01',kind:'manual',origin:'self'},
  {accountId:accounts[0]!,title:'Del admin',typeId:'followup',assignedUserEmail:adminEmail,dueDate:'2099-01-01',kind:'manual',origin:'admin'},
  {accountId:accounts[0]!,title:'De otra persona',typeId:'followup',assignedUserEmail:otherEmail,dueDate:'2099-01-01',kind:'manual',origin:'admin'},
 ]).returning('id').execute();taskIds.push(...tasks.map(t=>String(t.id)));
 const posted=await postPlan(adminCookie,plan.fingerprint);assert.equal(posted.status,200,'Fresh group plan executes');
 const target=(await db.selectFrom('crmAccounts').select('assignedUserEmail').where('id','=',accounts[0]!).executeTakeFirstOrThrow()).assignedUserEmail;
 assert.deepEqual((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','in',taskIds).orderBy('id').execute()).map(t=>t.assignedUserEmail),[target,target,otherEmail],'Pending tasks of the previous responsible follow the business');
 const assigned=await db.selectFrom('crmAccounts').select('assignedUserEmail').where('id','in',accounts.slice(0,2)).execute();assert.equal(new Set(assigned.map(row=>row.assignedUserEmail)).size,1,'Pair moved together');assert.notEqual(assigned[0]?.assignedUserEmail,adminEmail,'Pair moved to an active seller');
 const journal=await db.selectFrom('crmCommercialJournal').select('accountId').where('accountId','in',accounts.slice(0,2)).where('action','=','business_assignment_rebalanced').execute();assert.equal(journal.length,2,'One journal row is written per moved account');
 plan=await readPlan(adminCookie);await db.insertInto('crmAccountSellerGroupMembers').values({groupId:String(group.id),accountId:accounts[2]!,addedBy:adminEmail}).execute();
 assert.equal((await postPlan(adminCookie,plan.fingerprint)).status,400,'Adding a member invalidates the preview fingerprint');
 assert.equal((await get(request(sellerCookie))).status,403,'Non-admin cannot preview');assert.equal((await postPlan(sellerCookie,plan.fingerprint)).status,403,'Non-admin cannot execute');
 // Seller selection: an excluded seller receives nothing and her new businesses move to the included sellers.
 const secondEmail=`rebalance-second-${suffix}@example.com`;const second2=await db.insertInto('users').values({email:secondEmail,displayName:'Rebalance second',role:'user'}).returningAll().executeTakeFirstOrThrow();extraUserIds.push(second2.id);await db.insertInto('userPasswords').values({userId:second2.id,passwordHash:'test-only'}).execute();
 const owned=await db.insertInto('crmAccounts').values({nombre:`Rebalance excluded owner ${suffix}`,status:'new',assignedUserEmail:sellerEmail}).returning('id').executeTakeFirstOrThrow();accounts.push(String(owned.id));
 const selection=[secondEmail];
 const selectedPlan=superjson.parse(await(await previewFor(adminCookie,selection)).text()) as Awaited<ReturnType<typeof readPlan>>;
 assert.deepEqual(selectedPlan.users.map(row=>row.email),selection,'Preview lists only the selected recipients');assert.ok(selectedPlan.candidates.some(row=>row.email===sellerEmail),'Excluded seller stays a candidate');
 assert.ok(selectedPlan.moves.every(move=>move.toEmail!==sellerEmail),'Nothing is assigned to excluded sellers');assert.ok(selectedPlan.moves.some(move=>move.accountId===String(owned.id)),'Excluded seller new business is moved');
 assert.equal((await previewFor(adminCookie,[adminEmail])).status,400,'A selected email that is not a candidate is rejected');assert.equal((await previewFor(adminCookie,['not-an-email'])).status,400,'A malformed selection is rejected');
 assert.equal((await postPlan(adminCookie,selectedPlan.fingerprint,[adminEmail])).status,400,'POST rejects a non-candidate recipient');
 assert.equal((await postPlan(adminCookie,selectedPlan.fingerprint,[sellerEmail,secondEmail])).status,400,'POST with a different selection than the preview conflicts on the fingerprint');
 assert.equal((await postPlan(adminCookie,selectedPlan.fingerprint)).status,400,'POST without a selection does not match a selected preview');
 assert.equal((await postPlan(adminCookie,selectedPlan.fingerprint,selection)).status,200,'POST with the previewed selection executes');
 assert.equal((await db.selectFrom('crmAccounts').select('assignedUserEmail').where('id','=',String(owned.id)).executeTakeFirstOrThrow()).assignedUserEmail,secondEmail,'Excluded seller business went to the included seller');
 // Owner decision 2026-12-23: a business in Nuevo that someone already contacted never changes hands; a draft or a cancelled message is not contact.
 const fresh=async(name:string)=>{const row=await db.insertInto('crmAccounts').values({nombre:`Rebalance ${name} ${suffix}`,status:'new',assignedUserEmail:sellerEmail}).returning('id').executeTakeFirstOrThrow();accounts.push(String(row.id));return String(row.id);};
 const message=(accountId:string,status:string)=>sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,body,owner_email,last_actor_email,status,purpose) VALUES(${randomUUID()}::uuid,${accountId}::bigint,${accountId}::bigint,'whatsapp','5491100000000','Hola',${sellerEmail},${sellerEmail},${status},'first_contact')`.execute(db);
 const sent=await fresh('sent'),opened=await fresh('opened'),active=await fresh('activity'),draft=await fresh('draft'),cancelled=await fresh('cancelled'),notSent=await fresh('not-sent'),declined=await fresh('declined');
 const beforeContact=superjson.parse(await(await previewFor(adminCookie,selection)).text()) as Awaited<ReturnType<typeof readPlan>>;
 await message(sent,'manual_sent');await message(opened,'whatsapp_opened');await message(draft,'draft');await message(cancelled,'cancelled');await message(notSent,'manual_not_done');await message(declined,'rejected');
 // Opening a chat logs an activity that stays after «No lo voy a enviar»: it must not freeze the business.
 const opening=await db.insertInto('crmActivities').values({accountId:notSent,title:'WhatsApp abierto',typeId:'other',channel:'whatsapp',occurredAt:new Date(),actorEmail:sellerEmail}).returning('id').executeTakeFirstOrThrow();
 await db.updateTable('crmMessages').set({activityId:opening.id}).where('accountId','=',notSent).execute();
 await db.insertInto('crmActivities').values({accountId:active,title:'Contacto',typeId:'call',occurredAt:new Date(),actorEmail:sellerEmail}).execute();
 assert.equal((await postPlan(adminCookie,beforeContact.fingerprint,selection)).status,400,'A contact registered after the preview invalidates it');
 const contactPlan=superjson.parse(await(await previewFor(adminCookie,selection)).text()) as Awaited<ReturnType<typeof readPlan>>;const moving=new Set(contactPlan.moves.map(move=>move.accountId));
 assert.deepEqual([sent,opened,active,declined,draft,cancelled,notSent].map(id=>moving.has(id)),[false,false,false,false,true,true,true],'Contacted new businesses stay; messages that never went out do not count, nor does their activity');
 assert.equal((await postPlan(adminCookie,contactPlan.fingerprint,selection)).status,200);
 const owners=new Map((await db.selectFrom('crmAccounts').select(['id','assignedUserEmail']).where('id','in',[sent,opened,active,draft]).execute()).map(row=>[String(row.id),row.assignedUserEmail]));
 assert.deepEqual([sent,opened,active,draft].map(id=>owners.get(id)),[sellerEmail,sellerEmail,sellerEmail,secondEmail],'Only the untouched business changed hands');
 console.log('Business reassignment integration test passed');
}finally{
 if(taskIds.length)await db.deleteFrom('crmTasks').where('id','in',taskIds).execute();
 if(accounts.length){await db.deleteFrom('crmMessages').where('accountId','in',accounts).execute();await db.deleteFrom('crmActivities').where('accountId','in',accounts).execute();await db.deleteFrom('crmCommunicationJournal').where('accountId','in',accounts).execute().catch(()=>undefined);}
 if(accounts.length)await db.deleteFrom('crmWorkJournal').where('accountId','in',accounts).execute();
 if(accounts.length){await db.deleteFrom('crmCommercialJournal').where('accountId','in',accounts).execute();}
 await db.deleteFrom('crmCommercialJournal').where('actorEmail','=',adminEmail).execute();
 for(const row of assignmentSnapshot)await db.updateTable('crmAccounts').set({assignedUserEmail:row.assignedUserEmail}).where('id','=',row.id).where('mergedIntoId','is',null).where('assignedUserEmail','is distinct from',row.assignedUserEmail).execute();
 if(groups.length)await db.deleteFrom('crmAccountSellerGroups').where('id','in',groups).execute();
 if(accounts.length)await db.deleteFrom('crmAccounts').where('id','in',accounts).execute();
 await db.deleteFrom('sessions').where('userId','in',[admin.id,seller.id]).execute();
 await db.deleteFrom('users').where('id','in',[admin.id,seller.id,...extraUserIds]).execute();
 await db.deleteFrom('users').where('email','=',`rebalance-other-${suffix}@example.com`).execute();
 await db.destroy();
}
