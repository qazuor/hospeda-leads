import assert from 'node:assert/strict';
import superjson from 'superjson';
import {sql} from 'kysely';
import {db} from '../src/helpers/db';
import {post,get} from '../src/endpoints/dataQuality';
import {get as commercialGET} from '../src/endpoints/commercial';
import {handle as list} from '../src/endpoints/leads_GET';
import {readFile} from 'node:fs/promises';
import {setServerSession} from '../src/helpers/getSetServerSession';
import {businessFields} from '../src/helpers/dataNormalization';
import {seedDncTasks,assertDncCancelled,assertDncUntouched} from './lib/dnc-tasks';
import type {ImportReview,ImportResult,MergePreview,QualityDetail} from '../src/endpoints/dataQuality.schema';
import type {CommercialDetail} from '../src/endpoints/commercial.schema';
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use disposable DB');
const stamp=Date.now();
async function identity(role:'admin'|'user'){
 const u=await db.insertInto('users').values({email:`quality-${role}-${stamp}@example.com`,displayName:'Quality '+role,role}).returningAll().executeTakeFirstOrThrow();
 await db.insertInto('userPasswords').values({userId:u.id,passwordHash:'test-only'}).execute();// B-7: an active responsible accepted the invitation (has a password).
 const session={id:u.email,createdAt:Date.now(),lastAccessed:Date.now()};await db.insertInto('sessions').values({id:session.id,userId:u.id,expiresAt:new Date(Date.now()+3600000)}).execute();const r=new Response();await setServerSession(r,session);return {user:u,cookie:r.headers.get('set-cookie')!.split(';')[0]};
}
 const admin=await identity('admin'),user=await identity('user');
async function mutation<T>(body:unknown,status=200,cookie=admin.cookie){const r=await post(new Request('http://localhost/_api/data_quality',{method:'POST',headers:{cookie},body:superjson.stringify(body)}));const data=superjson.parse<T&{error?:string}>(await r.text());assert.equal(r.status,status,data.error);return data;}
async function detail(id:string){const r=await commercialGET(new Request('http://localhost/_api/commercial?accountId='+id,{headers:{cookie:admin.cookie}}));assert.equal(r.status,200);return superjson.parse<CommercialDetail>(await r.text());}
async function grouped(accounts:Array<{nombre:string;assignedUserEmail:string|null}>){const rows=[];for(const account of accounts)rows.push(await db.insertInto('crmAccounts').values(account).returningAll().executeTakeFirstOrThrow());const group=await db.insertInto('crmAccountSellerGroups').values({createdBy:admin.user.email,note:'merge fixture'}).returning('id').executeTakeFirstOrThrow();for(const account of rows)await db.insertInto('crmAccountSellerGroupMembers').values({groupId:group.id,accountId:account.id,addedBy:admin.user.email}).execute();return {rows,groupId:String(group.id)};}
try{
 assert.equal((await get(new Request('http://localhost/_api/data_quality'))).status,401);
 // The app module imports Phase-5 userscript code, so the removed routes are checked in its source instead of through app.request.
 {const routes=await readFile('src/server/app.ts','utf8');for(const path of ['/_api/leads_import','/_api/leads_ingest'])assert(!routes.includes("'"+path+"'"),path+' must stay removed');}
 // Smoke 3 m11: merging moves the source's pending tasks to the responsible of the business that remains; an admin's own task stays hers.
 {const other=await db.insertInto('users').values({email:`quality-other-${stamp}@example.com`,displayName:'Quality other',role:'user'}).returningAll().executeTakeFirstOrThrow();await db.insertInto('userPasswords').values({userId:other.id,passwordHash:'test-only'}).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:'Task merge source '+stamp,assignedUserEmail:other.email}).returningAll().executeTakeFirstOrThrow(),destination=await db.insertInto('crmAccounts').values({nombre:'Task merge destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const task=async(title:string,assignedUserEmail:string,status='pending')=>String((await db.insertInto('crmTasks').values({accountId:String(source.id),title,typeId:'followup',assignedUserEmail,dueDate:'2027-09-01' as never,status,completedAt:status==='completed'?new Date():null} as never).returning('id').executeTakeFirstOrThrow()).id);
  const third=await db.insertInto('users').values({email:`quality-third-${stamp}@example.com`,displayName:'Quality third',role:'user'}).returningAll().executeTakeFirstOrThrow();
  const sellerTask=await task('Seller pending '+stamp,other.email),adminTask=await task('Admin pending '+stamp,admin.user.email),doneTask=await task('Seller done '+stamp,other.email,'completed'),thirdTask=await task('Third seller pending '+stamp,third.email);
  const preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});
  await mutation({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true});
  const owners=Object.fromEntries((await db.selectFrom('crmTasks').select(['id','assignedUserEmail','accountId']).where('id','in',[sellerTask,adminTask,doneTask]).execute()).map(row=>[String(row.id),row]));
  assert.equal(owners[sellerTask]!.assignedUserEmail,user.user.email,'A pending seller task follows the remaining responsible');
  assert.equal(owners[adminTask]!.assignedUserEmail,admin.user.email,'An admin keeps her own task');
  assert.equal(owners[doneTask]!.assignedUserEmail,other.email,'Completed tasks keep their history');
  for(const id of [sellerTask,adminTask,doneTask])assert.equal(String(owners[id]!.accountId),String(destination.id));
  assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',thirdTask).executeTakeFirstOrThrow()).assignedUserEmail,third.email,'A third seller keeps her task');
  // The move is journaled by the crm_task_audit trigger with the merging admin as actor, and the new assignee gets a task notice.
  const moves=await db.selectFrom('crmWorkJournal').select(['actorEmail','afterValue']).where('entity','=','crm_tasks').where('entityId','=',sellerTask).where('action','=','UPDATE').execute();
assert.ok(moves.some(row=>row.actorEmail===admin.user.email&&(row.afterValue as {assignedUserEmail?:string}).assignedUserEmail===user.user.email),'task move journaled');
  assert.ok(await db.selectFrom('crmNotices').select('id').where('userEmail','=',user.user.email).where('kind','=','task_assigned').executeTakeFirst(),'new assignee notified');
 }
 // Review of bc0f83ee: a destination without an active responsible hands the source's pending seller tasks to the merging admin.
 {const seller2=await db.insertInto('users').values({email:`quality-src2-${stamp}@example.com`,displayName:'Quality src2',role:'user'}).returningAll().executeTakeFirstOrThrow();await db.insertInto('userPasswords').values({userId:seller2.id,passwordHash:'test-only'}).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:'Orphan merge source '+stamp,assignedUserEmail:seller2.email}).returningAll().executeTakeFirstOrThrow(),destination=await db.insertInto('crmAccounts').values({nombre:'Orphan merge destination '+stamp,assignedUserEmail:null}).returningAll().executeTakeFirstOrThrow();
  const orphan=String((await db.insertInto('crmTasks').values({accountId:String(source.id),title:'Orphan pending '+stamp,typeId:'followup',assignedUserEmail:seller2.email,dueDate:'2027-09-01' as never} as never).returning('id').executeTakeFirstOrThrow()).id);
  const preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});
  await mutation({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true});
  assert.equal((await db.selectFrom('crmTasks').select('assignedUserEmail').where('id','=',orphan).executeTakeFirstOrThrow()).assignedUserEmail,admin.user.email,'the merging admin receives the task');
 }
 // Linked business merge semantics and review-token membership freshness.
 {const fx=await grouped([{nombre:'Group source '+stamp,assignedUserEmail:user.user.email},{nombre:'Group peer '+stamp,assignedUserEmail:user.user.email}]),dest=await db.insertInto('crmAccounts').values({nombre:'Group destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  let preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(fx.rows[0]!.id),destinationId:String(dest.id)});assert(preview.sellerGroup?.destinationTakesSourcePlace);assert.equal(preview.sellerGroup.members.length,2);
  const added=await db.insertInto('crmAccounts').values({nombre:'Concurrent linked '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();await db.insertInto('crmAccountSellerGroupMembers').values({groupId:fx.groupId,accountId:added.id,addedBy:admin.user.email}).execute();
  await mutation({action:'merge_confirm',sourceId:String(fx.rows[0]!.id),destinationId:String(dest.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true},409);
  const changed=await mutation<MergePreview>({action:'merge_preview',sourceId:String(fx.rows[0]!.id),destinationId:String(dest.id)});assert.notEqual(changed.token,preview.token);assert.equal(changed.sellerGroup?.members.length,3);
  await mutation({action:'merge_confirm',sourceId:String(fx.rows[0]!.id),destinationId:String(dest.id),token:changed.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true});assert.equal((await db.selectFrom('crmAccountSellerGroupMembers').select('groupId').where('accountId','=',dest.id).executeTakeFirstOrThrow()).groupId,fx.groupId);
  }
 {const fx=await grouped([{nombre:'Same group source '+stamp,assignedUserEmail:user.user.email},{nombre:'Same group destination '+stamp,assignedUserEmail:user.user.email}]);const p=await mutation<MergePreview>({action:'merge_preview',sourceId:String(fx.rows[0]!.id),destinationId:String(fx.rows[1]!.id)});assert.equal(p.sellerGroup?.members.length,1);await mutation({action:'merge_confirm',sourceId:String(fx.rows[0]!.id),destinationId:String(fx.rows[1]!.id),token:p.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio revisado',confirm:true});assert.equal(await db.selectFrom('crmAccountSellerGroups').select('id').where('id','=',fx.groupId).executeTakeFirst(),undefined);}
 {const a=await grouped([{nombre:'Different group source '+stamp,assignedUserEmail:user.user.email},{nombre:'Source peer '+stamp,assignedUserEmail:user.user.email}]),b=await grouped([{nombre:'Different group destination '+stamp,assignedUserEmail:user.user.email},{nombre:'Destination peer '+stamp,assignedUserEmail:user.user.email}]);await mutation({action:'merge_preview',sourceId:String(a.rows[0]!.id),destinationId:String(b.rows[0]!.id)},409);}
 {const fx=await grouped([{nombre:'Seller mismatch source '+stamp,assignedUserEmail:admin.user.email},{nombre:'Seller mismatch peer '+stamp,assignedUserEmail:admin.user.email}]),dest=await db.insertInto('crmAccounts').values({nombre:'Seller mismatch destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();await mutation({action:'merge_preview',sourceId:String(fx.rows[0]!.id),destinationId:String(dest.id)},409);}
 // Classification rows participate in review tokens; confirmation unions them on the destination and leaves source rows intact.
 {const names=Array.from({length:9},(_,i)=>`Merge vertical ${i} ${stamp}`);await db.insertInto('crmVerticals').values(names.map(name=>({name,active:true}))).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:'Classification source '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const destination=await db.insertInto('crmAccounts').values({nombre:'Classification destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const addPair=(accountId:string,tipo:string)=>db.insertInto('crmAccountClassifications').values({accountId,tipo,subtipo:null,createdBy:admin.user.email}).execute();
  await addPair(String(source.id),names[0]!);await addPair(String(source.id),names[1]!);await addPair(String(destination.id),names[1]!);await addPair(String(destination.id),names[2]!);
  let preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});
  await db.insertInto('crmAccountClassifications').values({accountId:String(source.id),tipo:names[3]!,subtipo:null,createdBy:admin.user.email}).execute();
  await mutation({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Reviewed classification union',confirm:true},409);
  preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});
  const sourceRows=await db.selectFrom('crmAccountClassifications').selectAll().where('accountId','=',String(source.id)).orderBy('id').execute();
  await mutation({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Reviewed classification union',confirm:true});
  assert.deepEqual((await db.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',String(destination.id)).orderBy('tipo').execute()).map(row=>row.tipo).sort(),[names[0],names[1],names[2],names[3]].sort());
  assert.deepEqual(await db.selectFrom('crmAccountClassifications').selectAll().where('accountId','=',String(source.id)).orderBy('id').execute(),sourceRows,'Merge retains the source classification rows');
 }
 {const names=Array.from({length:9},(_,i)=>`Merge overflow ${i} ${stamp}`);await db.insertInto('crmVerticals').values(names.map(name=>({name,active:true}))).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:'Overflow source '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow(),destination=await db.insertInto('crmAccounts').values({nombre:'Overflow destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  await db.insertInto('crmAccountClassifications').values([{accountId:String(source.id),tipo:names[8]!,subtipo:null,createdBy:admin.user.email},...names.slice(0,8).map(tipo=>({accountId:String(destination.id),tipo,subtipo:null,createdBy:admin.user.email}))]).execute();
  const rejected=await mutation<{error?:string}>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)},400);
  assert.equal(rejected.error,'El negocio fusionado tendría más de 8 verticales. Quitá alguna antes de fusionar.');assert.equal((await db.selectFrom('crmAccounts').select('mergedIntoId').where('id','=',String(source.id)).executeTakeFirstOrThrow()).mergedIntoId,null);
 }
 {const names=Array.from({length:6},(_,i)=>`Merge normalized ${i} ${stamp}`);await db.insertInto('crmVerticals').values(names.map((name,i)=>({name,active:i!==0}))).execute();await db.insertInto('crmSubtypes').values({name:'Historical subtype '+stamp,typeName:names[0]!,active:false}).execute();
  const source=await db.insertInto('crmAccounts').values({nombre:'Normalized source '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow(),destination=await db.insertInto('crmAccounts').values({nombre:'Normalized destination '+stamp,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  await db.insertInto('crmAccountClassifications').values([{accountId:String(source.id),tipo:names[0]!,subtipo:null,createdBy:admin.user.email},...names.slice(1,5).map(tipo=>({accountId:String(source.id),tipo,subtipo:null,createdBy:admin.user.email})),{accountId:String(destination.id),tipo:names[0]!,subtipo:'Historical subtype '+stamp,createdBy:admin.user.email},...names.slice(1,5).map(tipo=>({accountId:String(destination.id),tipo,subtipo:null,createdBy:admin.user.email}))]).execute();
  const preview=await mutation<MergePreview>({action:'merge_preview',sourceId:String(source.id),destinationId:String(destination.id)});assert.equal((preview as MergePreview&{classificationPairs:unknown[]}).classificationPairs.length,5,'Overlapping and absorbed pairs count after normalization');
  await mutation({action:'merge_confirm',sourceId:String(source.id),destinationId:String(destination.id),token:preview.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Normalized historical classifications',confirm:true});assert.equal(await db.selectFrom('crmAccountClassifications').select('id').where('accountId','=',String(destination.id)).execute().then(rows=>rows.length),5);
 }
 {const fx=await grouped([{nombre:'Hard-delete member '+stamp,assignedUserEmail:user.user.email},{nombre:'Hard-delete peer '+stamp,assignedUserEmail:user.user.email}]);await db.deleteFrom('crmAccounts').where('id','=',fx.rows[0]!.id).execute();assert.equal(await db.selectFrom('crmAccountSellerGroups').select('id').where('id','=',fx.groupId).executeTakeFirst(),undefined);await db.deleteFrom('crmAccounts').where('id','=',fx.rows[1]!.id).execute();}
 const source=await db.insertInto('crmAccounts').values({nombre:'Fusión origen '+stamp,ciudad:'Colón',telefono:'03442123456',email:`source-${stamp}@example.com`,doNotContact:true,status:'client',clientSince:new Date('2026-01-01'),assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
 const dest=await db.insertInto('crmAccounts').values({nombre:'Fusión destino '+stamp,ciudad:'Colón',telefono:'+543442123456',email:`destination-${stamp}@example.com`,assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
 const destRetake=await db.insertInto('crmTasks').values({accountId:dest.id,title:'Retomar',typeId:'followup',kind:'retake',origin:'automatic',assignedUserEmail:user.user.email,dueDate:'2027-08-01' as never,priority:'media'}).returning('id').executeTakeFirstOrThrow();
 const c1=await db.insertInto('crmContacts').values({accountId:source.id,name:'Persona origen',isPrimary:true}).returningAll().executeTakeFirstOrThrow();
 await db.insertInto('crmContacts').values({accountId:dest.id,name:'Persona destino',isPrimary:true}).execute();
 const task=await db.insertInto('crmTasks').values({accountId:source.id,title:'Visitar',typeId:'visit',dueDate:'2026-10-10',contactIds:[String(c1.id)]}).returningAll().executeTakeFirstOrThrow();
 // Spec 111 business records move with the business: notes, sales, postponements, requests, reports and notices.
 const note=await db.insertInto('crmAccountNotes').values({accountId:source.id,authorEmail:user.user.email,body:'Nota del negocio'}).returning('id').executeTakeFirstOrThrow();
 const sale=await sql<{id:string}>`INSERT INTO crm_account_sales(account_id,seller_email,previous_status) VALUES(${source.id},${user.user.email},'interested') RETURNING id`.execute(db);
 const postponement=await sql<{id:string}>`INSERT INTO crm_task_postponements(task_id,account_id,actor_email,reason_code,from_date,to_date) VALUES(${task.id},${source.id},${user.user.email},'no_answer','2026-10-10','2026-10-12') RETURNING id`.execute(db);
 const notice=await sql<{id:string}>`INSERT INTO crm_notices(user_email,kind,account_id,title) VALUES(${user.user.email},'business_replied',${source.id},'Te respondió') RETURNING id`.execute(db);
 // D3: pending tasks of both businesses (the source's move to the survivor) are cancelled when the merge leaves the survivor No contactar.
 const bystander=await db.insertInto('crmAccounts').values({nombre:'Zz Fusión ajeno '+stamp}).returningAll().executeTakeFirstOrThrow();
 const fxSource=await seedDncTasks({accountId:source.id,email:user.user.email,otherAccountId:bystander.id}),fxDest=await seedDncTasks({accountId:dest.id,email:user.user.email,otherAccountId:bystander.id});
 const activity=await db.insertInto('crmActivities').values({accountId:source.id,taskId:task.id,title:'Contacto realizado',typeId:'call',occurredAt:new Date('2026-09-01'),contactIds:[String(c1.id)],how:'call',outcome:'talked'}).returningAll().executeTakeFirstOrThrow();
 await db.insertInto('crmCommercialJournal').values({accountId:source.id,action:'original',actorName:'Histórico',metadata:{identity:source.nombre}}).execute();
 const oldWork=await db.selectFrom('crmWorkJournal').selectAll().where('accountId','=',source.id).execute();
 await mutation({action:'merge_preview',sourceId:source.id,destinationId:dest.id},403,user.cookie);
 let p=await mutation<MergePreview>({action:'merge_preview',sourceId:source.id,destinationId:dest.id});
 const selections=Object.fromEntries(businessFields.map(f=>[f,'destination']));selections.telefono='source';
 const mergeBody=()=>({action:'merge_confirm',sourceId:source.id,destinationId:dest.id,token:p.token,selections,reason:'Mismo negocio revisado',confirm:true});
 await db.insertInto('crmAccountNotes').values({accountId:source.id,authorEmail:user.user.email,body:'Cambio concurrente'}).execute();await mutation(mergeBody(),409);
 // Two pending sales cannot be merged (one pending sale per business).
 const destSale=await sql<{id:string}>`INSERT INTO crm_account_sales(account_id,seller_email,previous_status) VALUES(${dest.id},${user.user.email},'interested') RETURNING id`.execute(db);
 p=await mutation<MergePreview>({action:'merge_preview',sourceId:source.id,destinationId:dest.id});
 assert.match((await mutation<{error:string}>(mergeBody(),409)).error,/venta pendiente/);
 await sql`DELETE FROM crm_account_sales WHERE id=${destSale.rows[0]!.id}`.execute(db);
 p=await mutation<MergePreview>({action:'merge_preview',sourceId:source.id,destinationId:dest.id});
 // Fault injection after relationships moved: transaction must restore all intermediate writes.
 await sql`CREATE FUNCTION quality_test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Injected merge failure'; END $$`.execute(db);
 await sql`CREATE TRIGGER quality_test_fail BEFORE INSERT ON crm_account_merges FOR EACH ROW EXECUTE FUNCTION quality_test_fail()`.execute(db);
 await mutation(mergeBody(),400);
 assert.equal((await detail(source.id)).account.id,source.id);assert.equal((await db.selectFrom('crmTasks').selectAll().where('id','=',task.id).executeTakeFirstOrThrow()).accountId,source.id);assert.equal((await db.selectFrom('crmContacts').selectAll().where('id','=',c1.id).executeTakeFirstOrThrow()).isPrimary,true);
 await assertDncUntouched(fxSource,'failed merge (source)');await assertDncUntouched(fxDest,'failed merge (survivor)');
 await sql`DROP TRIGGER quality_test_fail ON crm_account_merges; DROP FUNCTION quality_test_fail()`.execute(db);
 p=await mutation<MergePreview>({action:'merge_preview',sourceId:source.id,destinationId:dest.id});await mutation(mergeBody());
 {const t=await db.selectFrom('crmTasks').select(['status','result']).where('id','=',destRetake.id).executeTakeFirstOrThrow();assert.equal(t.status,'cancelled','a merge with the No contactar policy cancels the survivor retake task');assert.match(String(t.result),/No contactar/);}
 await assertDncCancelled(fxSource,admin.user.email,'merge (tasks moved from the source)');await assertDncCancelled(fxDest,admin.user.email,'merge (survivor tasks)');
 const d=await detail(source.id);assert.equal(d.account.id,dest.id);assert.equal(d.account.doNotContact,true);assert.equal(d.account.commercialStatus,'client');assert.equal(d.account.telefono,source.telefono);assert(await db.selectFrom('crmCommercialJournal').select('id').where('accountId','=',source.id).where('action','=','original').executeTakeFirst(),'History stays on the merged source');
 assert.equal(d.contacts.length,2);assert.equal(d.contacts.filter(c=>c.isPrimary).length,1);
 for(const [table,id] of [['crm_account_notes',note.id],['crm_account_sales',sale.rows[0]!.id],['crm_task_postponements',postponement.rows[0]!.id],['crm_notices',notice.rows[0]!.id]] as const)
  assert.equal(String((await sql<{accountId:string}>`SELECT account_id FROM ${sql.table(table)} WHERE id=${id}`.execute(db)).rows[0]!.accountId),String(dest.id),table+' moves to the survivor');
 for(const old of oldWork)assert.deepEqual(await db.selectFrom('crmWorkJournal').selectAll().where('id','=',old.id).executeTakeFirstOrThrow(),old);
 assert.equal((await db.selectFrom('crmActivities').selectAll().where('id','=',activity.id).executeTakeFirstOrThrow()).accountId,dest.id);
 const sourceAfter=await db.selectFrom('crmAccounts').selectAll().where('id','=',source.id).executeTakeFirstOrThrow();assert.equal(sourceAfter.mergedIntoId,dest.id);
 await mutation(mergeBody(),409);
 // D3: the SURVIVING business was already No contactar and the source is not: tasks moved from the source are cancelled too.
 {const src=await db.insertInto('crmAccounts').values({nombre:'Zz Fusión fuente libre '+stamp,ciudad:'Gualeguaychú',assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const dst=await db.insertInto('crmAccounts').values({nombre:'Zz Fusión sobreviviente DNC '+stamp,ciudad:'Gualeguaychú',doNotContact:true}).returningAll().executeTakeFirstOrThrow();
  const fx=await seedDncTasks({accountId:src.id,email:user.user.email,otherAccountId:bystander.id});
  const sel=Object.fromEntries(businessFields.map(f=>[f,'destination']));
  const pv=await mutation<MergePreview>({action:'merge_preview',sourceId:src.id,destinationId:dst.id});
  assert.equal(pv.policy.doNotContact,true);
  await mutation({action:'merge_confirm',sourceId:src.id,destinationId:dst.id,token:pv.token,selections:sel,reason:'Sobreviviente ya bloqueado',confirm:true});
  await assertDncCancelled(fx,admin.user.email,'merge into an already No contactar business');}
 // Without No contactar, the absorbed business's automatic task moves to the survivor and stays pending.
 {const src=await db.insertInto('crmAccounts').values({nombre:'Zz Fusión retomar origen '+stamp,ciudad:'Federación',assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const dst=await db.insertInto('crmAccounts').values({nombre:'Zz Fusión retomar destino '+stamp,ciudad:'Federación',assignedUserEmail:user.user.email}).returningAll().executeTakeFirstOrThrow();
  const retake=await db.insertInto('crmTasks').values({accountId:src.id,title:'Retomar',typeId:'followup',kind:'retake',origin:'automatic',assignedUserEmail:user.user.email,dueDate:'2027-09-01' as never,priority:'media'}).returning('id').executeTakeFirstOrThrow();
  const pv=await mutation<MergePreview>({action:'merge_preview',sourceId:src.id,destinationId:dst.id});
  assert.equal(pv.policy.doNotContact,false);
  await mutation({action:'merge_confirm',sourceId:src.id,destinationId:dst.id,token:pv.token,selections:Object.fromEntries(businessFields.map(f=>[f,'destination'])),reason:'Mismo negocio con tarea',confirm:true});
  const t=await db.selectFrom('crmTasks').select(['accountId','status','assignedUserEmail','result']).where('id','=',retake.id).executeTakeFirstOrThrow();
  assert.equal(t.accountId,dst.id,'the automatic task moves to the survivor');assert.equal(t.status,'pending','and stays pending when the survivor is not No contactar');assert.equal(t.assignedUserEmail,user.user.email);assert.equal(t.result,null);}
 const listing=await list(new Request('http://localhost/_api/leads?entity=business&q='+encodeURIComponent('Fusión'),{headers:{cookie:admin.cookie}}));const rows=superjson.parse<{rows:Array<{accountId:string}>}>(await listing.text());assert(!rows.rows.some(r=>r.accountId===source.id));assert(rows.rows.some(r=>r.accountId===dest.id));
 // U-09: imports cannot create or rename into a duplicate of a No contactar business (acknowledge does not lift it)
 {const dnc=await db.insertInto('crmAccounts').values({nombre:'Cabañas Bloqueo '+stamp,ciudad:'Colón',doNotContact:true}).returningAll().executeTakeFirstOrThrow();
  const free=await db.insertInto('crmAccounts').values({nombre:'Libre '+stamp,ciudad:'Colón',email:`libre-${stamp}@example.com`,assignedUserEmail:admin.user.email}).returningAll().executeTakeFirstOrThrow();
  const run=async(rows:Record<string,string>[],decision:Record<string,unknown>,status:number)=>{const r=await mutation<ImportReview>({action:'import_preview',rows,source:'CSV dnc'});const m=r.rows[0].matches.find(x=>x.id===(decision.targetId as string|undefined));return mutation({action:'import_confirm',batchId:r.batchId,decisions:[{index:0,acknowledge:true,...decision,...(m?{revision:m.revision}:{})}],confirm:true},status);};
  await run([{nombre:dnc.nombre,ciudad:'Colón'}],{action:'create'},409);
  await run([{nombre:dnc.nombre,ciudad:'Colón',email:free.email!}],{action:'update',targetId:String(free.id)},409);
  await run([{nombre:'Cabanas Bloqueo '+stamp,ciudad:'Colón'}],{action:'create'},200);// ñ is not n
  await db.deleteFrom('crmAccounts').where('id','in',[dnc.id,free.id]).execute().catch(()=>undefined);}
 // Reviewed import, invalid rows, conservative updates and replay protection.
 const importRows=[{nombre:'Import '+stamp,ciudad:'Colón',email:`import-${stamp}@example.com`},{nombre:'Inválido',email:'bad'},{nombre:dest.nombre,ciudad:'Colón',telefono:''}];
 const tasksCount=async()=>Number((await db.selectFrom('crmTasks').select(eb=>eb.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);const count=await tasksCount();
 let review=await mutation<ImportReview>({action:'import_preview',rows:importRows,source:'CSV test'});
 assert.equal(await tasksCount(),count);
 assert(review.rows[1].errors.length);const match=review.rows[2].matches.find(m=>m.id===dest.id)!;assert(match);
 const decisions=[{index:0,action:'create'},{index:1,action:'skip'},{index:2,action:'update',targetId:dest.id,revision:match.revision,acknowledge:true}];
 const body={action:'import_confirm',batchId:review.batchId,decisions,confirm:true};
 await mutation({...body,decisions:[decisions[0],{index:1,action:'create'},decisions[2]]},400);assert.equal(await tasksCount(),count);
 const concurrent=await Promise.all([mutation<ImportResult>(body),mutation<ImportResult>(body)]);
 const result=concurrent[0];assert.deepEqual(concurrent[1],result);assert.equal(result.imported,1);assert.equal(result.updated,1);assert.equal(result.skipped,1);
 assert.equal((await detail(dest.id)).account.telefono,source.telefono);
 assert.deepEqual(await mutation<ImportResult>(body),result);assert.equal(await tasksCount(),count);
 const retry=await mutation<ImportReview>({action:'import_preview',rows:importRows,source:'Otra fuente'});assert.equal(retry.batchId,review.batchId);assert.equal(retry.status,'completed');
 const qualityResponse=await get(new Request('http://localhost/_api/data_quality?accountId='+dest.id,{headers:{cookie:admin.cookie}}));const quality=superjson.parse<QualityDetail>(await qualityResponse.text());assert(quality.evidence.some(e=>e.batchId===review.batchId));
 // Import conflicts cannot partially apply earlier rows.
 review=await mutation<ImportReview>({action:'import_preview',rows:[{nombre:dest.nombre,ciudad:'Colón',email:`next-${stamp}@example.com`}],source:'Concurrent test'});const m=review.rows[0].matches.find(m=>m.id===dest.id)!;
 await db.updateTable('crmAccounts').set({updatedAt:new Date(),email:`concurrent-${stamp}@example.com`}).where('id','=',dest.id).execute();await mutation({action:'import_confirm',batchId:review.batchId,decisions:[{index:0,action:'update',targetId:dest.id,revision:m.revision,acknowledge:true}],confirm:true},409);
 await mutation({action:'import_preview',rows:[{nombre:'No asignar',asignadoA:admin.user.email}],source:'Permiso'},403,user.cookie);
 console.log('Quality integration: permissions, preview/no writes, invalid row rollback, safe empty updates, batch replay, conflicts, merge fault rollback, full references/history, canonical links and archived origin passed');
}catch(e){console.error(e);process.exitCode=1;}finally{await Promise.race([db.destroy(),new Promise(r=>setTimeout(r,5000))]);process.exit();}
