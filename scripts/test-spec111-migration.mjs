import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';

// Spec 111 migrations 067–074: replays 001–066 in an isolated schema with fixtures, checks the fail-closed guard, the drops, the status
// conversion, the new CHECKs, triggers, partial uniques, the general-task guard and the new indexes. Everything rolls back.
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable database');
const database=postgres(process.env.DATABASE_URL,{max:1,prepare:false,path:process.env.CRM_TEST_DATABASE_SOCKET});
const rollback=new Error('intentional test rollback');
const spec111=['067_spec111_drop_managements.sql','068_spec111_business_status.sql','069_spec111_tasks_activities.sql','070_spec111_business_workflow.sql','071_spec111_sales_material_social.sql','072_spec111_indexes.sql','073_spec111_new_business_requests.sql','074_spec111_restore_carryover.sql'];
try{
 const tracked=await database`SELECT name FROM schema_migrations WHERE name=ANY(${spec111})`;
 assert.equal(tracked.length,spec111.length,'The migration runner must have recorded 067–074 once each');
 const files=Object.fromEntries(await Promise.all(spec111.map(async name=>[name.slice(0,3),await readFile('migrations/'+name,'utf8')])));
 await database.begin(async tx=>{
  const schema='spec111_migration_'+Date.now();
  await tx.unsafe(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public`);
  console.log('Applying migrations 001–066 to an isolated schema');
  for(const name of (await readdir('migrations')).filter(n=>n.endsWith('.sql')&&n<'067').sort())await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  async function expectError(statement,match,label){
   await tx.unsafe('SAVEPOINT expect_error');let caught;
   try{await statement();}catch(error){caught=error;}
   await tx.unsafe('ROLLBACK TO SAVEPOINT expect_error');await tx.unsafe('RELEASE SAVEPOINT expect_error');
   assert.ok(caught,`${label}: expected an error`);
   if(/^\d{5}$/.test(match))assert.equal(caught.code,match,`${label}: expected PostgreSQL error ${match}, got ${caught.code} ${caught.message}`);
   else assert.match(caught.message,new RegExp(match),label);
  }
  const count=async table=>Number((await tx.unsafe(`SELECT count(*) AS n FROM ${table}`))[0].n);
  const inSchema=async name=>(await tx`SELECT to_regclass(${schema+'.'+name}) AS r`)[0].r!==null;

  // Fixtures on the 066 schema.
  await tx`INSERT INTO users(email,display_name,role) VALUES('seller@example.com','Vendedora','user'),('admin@example.com','Admin','admin')`;
  const [filtered,managed,client,plain,archived]=await tx`INSERT INTO crm_accounts(nombre,ciudad,assigned_user_email,review_status,do_not_contact) VALUES
   ('Filtrado','Colón','seller@example.com','filtered',true),('Con gestión','Colón','seller@example.com',NULL,false),('Cliente viejo','Colón','seller@example.com',NULL,false),
   ('Sin filtrar','Colón',NULL,NULL,false),('Archivado','Colón','seller@example.com','filtered',false) RETURNING id`;
  await tx`UPDATE crm_accounts SET status='in_management' WHERE id=${managed.id}`;
  await tx`UPDATE crm_accounts SET is_client=true WHERE id=${client.id}`;
  await tx`UPDATE crm_accounts SET archived_at=now() WHERE id=${archived.id}`;
  const before=Object.fromEntries((await tx`SELECT id,status,is_client,archived_at FROM crm_accounts`).map(r=>[String(r.id),r]));
  assert.equal(before[String(archived.id)].status,'archived');
  assert.equal(before[String(client.id)].is_client,true);
  await tx`INSERT INTO leads(account_id,nombre,opportunity_name,tipo,ciudad,estado,assigned_user_email) VALUES(${managed.id},'Con gestión','Gestión','Alojamiento','Colón','Cargado','seller@example.com')`;

  console.log('067: the guard fails closed while activity exists');
  await expectError(()=>tx.unsafe(files['067']),'Spec 111: ejecutá antes el paso de datos .*Tabla leads con filas','guard on leads');
  for(const table of ['crm_tasks','crm_activities','lead_notes','crm_objections','crm_pipeline_events','leads','lead_journal','crm_work_journal','crm_commercial_journal'])await tx.unsafe(`DELETE FROM ${table}`);
  for(const table of ['leads','lead_notes','lead_journal','crm_tasks','crm_activities','crm_work_journal','crm_pipeline_events','crm_commercial_journal'])assert.equal(await count(table),0,`${table} emptied`);
  await tx`UPDATE crm_accounts SET deleted_at=now() WHERE id=${plain.id}`;
  await expectError(()=>tx.unsafe(files['067']),'Tabla crm_accounts \\(papelera o fusionados\\) con filas','guard on trashed businesses');
  await tx`UPDATE crm_accounts SET deleted_at=NULL WHERE id=${plain.id}`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,lead_id,channel,reason,actor_email) VALUES(${plain.id},999,'all','fixture','admin@example.com')`;
  await expectError(()=>tx.unsafe(files['067']),'Tabla crm_contact_restrictions \\(con lead_id\\) con filas','guard on restrictions with lead_id');
  await tx`DELETE FROM crm_contact_restrictions`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,channel,reason,actor_email) VALUES(${plain.id},'whatsapp','fixture','admin@example.com')`;

  console.log('067: drops managements, lead_id columns, triggers and functions');
  await tx.unsafe(files['067']);
  for(const table of ['leads','lead_notes','lead_journal','crm_objections','crm_pipeline_events','crm_objection_types','crm_loss_reasons','crm_pipeline_config_journal','crm_management_reasons','crm_stages'])assert.equal(await inSchema(table),false,`${table} dropped`);
  const leftovers=await tx`SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=${schema} AND (column_name IN ('lead_id','related_lead_id','source_lead_id','management_type','legacy'))`;
  assert.deepEqual(leftovers.map(r=>`${r.table_name}.${r.column_name}`),[],'no management columns left');
  const functions=await tx`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=${schema} ORDER BY 1`;
  assert.deepEqual(functions.map(r=>r.proname).filter(n=>n.startsWith('crm_')),['crm_account_family','crm_active_account_guard','crm_audit_business_state','crm_audit_resource','crm_audit_work','crm_sync_client_indicator']);
  const triggers=await tx`SELECT t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${schema} AND NOT t.tgisinternal AND t.tgname=ANY(${['crm_account_projection_sync','crm_task_next_action','crm_activity_contact','crm_rules_config_audit']})`;
  assert.equal(triggers.length,0,'projection triggers on surviving tables dropped');
  const indexes=Object.fromEntries((await tx`SELECT indexname,indexdef FROM pg_indexes WHERE schemaname=${schema} AND indexname IN ('crm_document_link_unique','crm_restrictions_active')`).map(r=>[r.indexname,r.indexdef]));
  assert.match(indexes.crm_document_link_unique,/UNIQUE INDEX .*\(document_id, account_id, COALESCE\(activity_id, \(0\)::bigint\)\)/);
  assert.match(indexes.crm_restrictions_active,/\(account_id, contact_id\) WHERE \(lifted_at IS NULL\)/);
  assert.equal(await count('crm_contact_restrictions'),1,'restrictions without lead_id survive');
  assert.equal(Number((await tx`SELECT count(*) AS n FROM app_settings WHERE key IN ('crm_opportunity_stages','crm_priority_rules','crm_contact_outcome_since')`)[0].n),0);
  assert.equal(await count('crm_accounts'),5,'no business deleted');

  console.log('068: status conversion, CHECK, sync trigger and audit with origin and actor_role');
  await tx.unsafe(files['068']);
  const after=Object.fromEntries((await tx`SELECT id,status,verified_at,is_client,commercial_status,archived_at,do_not_contact,no_answer_streak FROM crm_accounts`).map(r=>[String(r.id),r]));
  const state=id=>after[String(id)];
  assert.deepEqual([state(filtered.id).status,!!state(filtered.id).verified_at,state(filtered.id).do_not_contact],['new',true,true],'filtered → new + verified, DNC kept');
  assert.deepEqual([state(managed.id).status,!!state(managed.id).verified_at],['new',true],'in_management → new + verified');
  assert.deepEqual([state(client.id).status,state(client.id).is_client,state(client.id).commercial_status],['client',true,'client'],'client kept as client');
  assert.deepEqual([state(plain.id).status,state(plain.id).verified_at],['new',null],'not filtered → new, unverified');
  assert.deepEqual([state(archived.id).status,!!state(archived.id).verified_at,!!state(archived.id).archived_at],['new',true,true],'archived keeps archived_at');
  assert.equal(state(plain.id).no_answer_streak,0);
  const accountColumns=(await tx`SELECT column_name FROM information_schema.columns WHERE table_schema=${schema} AND table_name='crm_accounts'`).map(r=>r.column_name);
  for(const gone of ['recontact_at','review_status'])assert.equal(accountColumns.includes(gone),false,`${gone} dropped`);
  for(const added of ['verified_at','verified_by_email','no_answer_streak'])assert.ok(accountColumns.includes(added),`${added} added`);
  await expectError(()=>tx`UPDATE crm_accounts SET status='reviewed' WHERE id=${plain.id}`,'23514','old status rejected');
  await expectError(()=>tx`UPDATE crm_accounts SET status='archived' WHERE id=${plain.id}`,'23514','archived is not a status');
  await expectError(()=>tx`UPDATE crm_accounts SET no_answer_streak=-1 WHERE id=${plain.id}`,'23514','negative streak rejected');
  await expectError(()=>tx`UPDATE crm_accounts SET is_client=true WHERE id=${plain.id}`,'El estado Cliente se cambia desde el estado del negocio','is_client alone rejected');
  await expectError(()=>tx`UPDATE crm_accounts SET commercial_status='client' WHERE id=${plain.id}`,'El estado Cliente se cambia desde el estado del negocio','commercial_status alone rejected');
  await tx`UPDATE crm_accounts SET status='client' WHERE id=${plain.id}`;
  let row=(await tx`SELECT is_client,commercial_status,client_since FROM crm_accounts WHERE id=${plain.id}`)[0];
  assert.deepEqual([row.is_client,row.commercial_status,!!row.client_since],[true,'client',true],'client derived from status');
  await tx`UPDATE crm_accounts SET status='interested' WHERE id=${plain.id}`;
  row=(await tx`SELECT is_client,commercial_status,client_since FROM crm_accounts WHERE id=${plain.id}`)[0];
  assert.deepEqual([row.is_client,row.commercial_status,row.client_since],[false,'prospect',null],'leaving client clears the indicators');
  const [inserted]=await tx`INSERT INTO crm_accounts(nombre,status,is_client) VALUES('Alta como cliente','client',false) RETURNING id,is_client,commercial_status`;
  assert.deepEqual([inserted.is_client,inserted.commercial_status],[true,'client'],'insert follows the status');
  const [defaulted]=await tx`INSERT INTO crm_accounts(nombre,is_client) VALUES('Alta nueva',true) RETURNING status,is_client`;
  assert.deepEqual([defaulted.status,defaulted.is_client],['new',false],'status is the only source of truth');
  await tx`SELECT set_config('crm.actor_email','seller@example.com',true),set_config('crm.state_change_origin','communication',true)`;
  const journalBefore=await count('crm_commercial_journal');
  await tx`UPDATE crm_accounts SET status='contacted',verified_at=now(),verified_by_email='seller@example.com' WHERE id=${plain.id}`;
  const events=await tx`SELECT action,actor_email,actor_name,metadata FROM crm_commercial_journal WHERE account_id=${plain.id} ORDER BY id DESC LIMIT 2`;
  assert.equal(await count('crm_commercial_journal'),journalBefore+2,'status change and verification are two journal rows');
  const statusEvent=events.find(e=>e.action==='business_status_changed'),verifiedEvent=events.find(e=>e.action==='business_verified');
  assert.ok(statusEvent&&verifiedEvent);
  assert.deepEqual([statusEvent.metadata.before.status,statusEvent.metadata.after.status,statusEvent.metadata.origin,statusEvent.metadata.actor_role,statusEvent.actor_name],['interested','contacted','communication','user','Vendedora']);
  assert.equal(verifiedEvent.metadata.after.verified_by_email,'seller@example.com');
  assert.equal(verifiedEvent.metadata.origin,'communication');
  await tx`SELECT set_config('crm.actor_email','admin@example.com',true),set_config('crm.state_change_origin','sale_confirmed',true)`;
  await tx`UPDATE crm_accounts SET status='client' WHERE id=${plain.id}`;
  const confirmed=(await tx`SELECT action,metadata FROM crm_commercial_journal WHERE account_id=${plain.id} ORDER BY id DESC LIMIT 1`)[0];
  assert.deepEqual([confirmed.action,confirmed.metadata.origin,confirmed.metadata.actor_role,confirmed.metadata.after.status],['converted_to_client','sale_confirmed','admin','client']);
  await tx`SELECT set_config('crm.actor_email','',true),set_config('crm.state_change_origin','',true)`;
  await tx`UPDATE crm_accounts SET do_not_contact=true WHERE id=${plain.id}`;
  const system=(await tx`SELECT action,actor_name,metadata FROM crm_commercial_journal WHERE account_id=${plain.id} ORDER BY id DESC LIMIT 1`)[0];
  assert.deepEqual([system.action,system.actor_name,system.metadata.origin,system.metadata.actor_role],['contact_policy','Sistema','system',null]);

  console.log('069–071: general tasks, task kind/origin, postponements, communications, sales, requests, reports, notices, material');
  await tx.unsafe(files['069']);
  await tx.unsafe(files['070']);
  await tx.unsafe(files['071']);
  const typeId=(await tx`SELECT id FROM crm_work_types ORDER BY id LIMIT 1`)[0].id;
  const [general]=await tx`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date) VALUES(NULL,'Tarea general',${typeId},'seller@example.com','2026-12-10') RETURNING id,kind,origin`;
  assert.deepEqual([general.kind,general.origin],['manual','self'],'defaults: manual task created by oneself');
  assert.equal(Number((await tx`SELECT count(*) AS n FROM crm_work_journal WHERE entity='crm_tasks' AND entity_id=${general.id} AND account_id IS NULL`)[0].n),1,'general task journaled without business');
  await expectError(()=>tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date,kind) VALUES(NULL,'Sin negocio',${typeId},'2026-12-10','next_contact')`,'23514','automatic kinds need a business');
  await expectError(()=>tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date,kind) VALUES(${filtered.id},'Mal tipo',${typeId},'2026-12-10','follow')`,'23514','unknown kind');
  await expectError(()=>tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date,origin) VALUES(${filtered.id},'Mal origen',${typeId},'2026-12-10','robot')`,'23514','unknown origin');
  const requestKey='00000000-0000-4000-8000-000000000001',batch='00000000-0000-4000-8000-0000000000b1';
  const [task]=await tx`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,kind,origin,created_by_email,request_key,assignment_batch_id) VALUES(${filtered.id},'Volver a llamar',${typeId},'seller@example.com','2026-12-03','next_contact','automatic','seller@example.com',${requestKey},${batch}) RETURNING id`;
  await expectError(()=>tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date,request_key) VALUES(${filtered.id},'Repetida',${typeId},'2026-12-03',${requestKey})`,'23505','task request_key is unique');
  await tx`INSERT INTO crm_tasks(account_id,title,type_id,assigned_user_email,due_date,origin,assignment_batch_id) VALUES(${filtered.id},'Del admin',${typeId},'admin@example.com','2026-12-03','admin',${batch})`;
  await tx`UPDATE crm_accounts SET merged_into_id=${managed.id} WHERE id=${archived.id}`;
  await expectError(()=>tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date) VALUES(${archived.id},'En fusionado',${typeId},'2026-12-03')`,'Negocio fusionado','merged-business guard still applies to tasks with a business');
  await tx`INSERT INTO crm_tasks(account_id,title,type_id,due_date) VALUES(NULL,'Otra general',${typeId},'2026-12-03')`;
  const taskColumns=(await tx`SELECT column_name FROM information_schema.columns WHERE table_schema=${schema} AND table_name='crm_tasks'`).map(r=>r.column_name);
  for(const gone of ['outcome','continuation','continuation_reason','purpose','communication_response_id'])assert.equal(taskColumns.includes(gone),false,`crm_tasks.${gone} dropped`);
  const postpone=(code,text,from,to)=>tx`INSERT INTO crm_task_postponements(task_id,account_id,from_date,to_date,reason_code,reason_text,actor_email) VALUES(${task.id},${filtered.id},${from},${to},${code},${text},'seller@example.com')`;
  await postpone('no_answer',null,'2026-12-03','2026-12-06');
  await postpone('other','Me pidió el lunes','2026-12-06','2026-12-07');
  await expectError(()=>postpone('other',null,'2026-12-03','2026-12-06'),'23514','«Otro» needs a text');
  await expectError(()=>postpone('no_answer','ok','2026-12-03','2026-12-06'),'23514','reason text of 2 characters');
  await expectError(()=>postpone('no_answer',null,'2026-12-03','2026-12-03'),'23514','postponing needs a later date');
  await expectError(()=>postpone('forgot',null,'2026-12-03','2026-12-04'),'23514','unknown reason code');
  const activity=(how,outcome,key=null)=>tx`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,how,outcome,request_key) VALUES(${filtered.id},${typeId},'Comunicación',now(),${how},${outcome},${key}) RETURNING id`;
  const [communication]=await activity('call','no_answer',requestKey);
  await expectError(()=>activity('whatsapp','talked',requestKey),'23505','activity request_key is unique');
  await expectError(()=>activity('call',null),'23514','how without outcome');
  await expectError(()=>activity(null,'talked'),'23514','outcome without how');
  await expectError(()=>activity('call','replied'),'23514','old outcome rejected');
  await expectError(()=>activity('email','talked'),'23514','unknown how');
  await activity(null,null);
  const activityColumns=(await tx`SELECT column_name FROM information_schema.columns WHERE table_schema=${schema} AND table_name='crm_activities'`).map(r=>r.column_name);
  for(const gone of ['continuation','continuation_reason','purpose','outcome_response_id'])assert.equal(activityColumns.includes(gone),false,`crm_activities.${gone} dropped`);
  const sale=(status,extra={})=>tx`INSERT INTO crm_account_sales(account_id,seller_email,previous_status,status,decided_at,reject_reason,activity_id) VALUES(${filtered.id},'seller@example.com',${extra.previous??'interested'},${status},${extra.decidedAt??null},${extra.reason??null},${communication.id}) RETURNING id`;
  const [pending]=await sale('pending');
  await expectError(()=>sale('pending'),'23505','one pending sale per business');
  await expectError(()=>sale('confirmed'),'23514','a decided sale needs decided_at');
  await expectError(()=>sale('rejected',{decidedAt:new Date()}),'23514','a rejected sale needs a reason');
  await expectError(()=>sale('rejected',{decidedAt:new Date(),reason:'no'}),'23514','reject reason of 2 characters');
  await expectError(()=>sale('confirmed',{decidedAt:new Date(),previous:'client'}),'23514','previous status cannot be client');
  await tx`UPDATE crm_account_sales SET status='rejected',decided_at=now(),decided_by_email='admin@example.com',reject_reason='No pagó la seña' WHERE id=${pending.id}`;
  await sale('pending');
  const request=kind=>tx`INSERT INTO crm_business_requests(account_id,requester_email,kind,owner_at_request) VALUES(${filtered.id},'admin@example.com',${kind},'seller@example.com') RETURNING id`;
  const [firstRequest]=await request('transfer');
  await expectError(()=>request('transfer'),'23505','one pending request per business and requester');
  await expectError(()=>request('steal'),'23514','unknown request kind');
  await tx`UPDATE crm_business_requests SET status='rejected',decided_at=now() WHERE id=${firstRequest.id}`;
  await request('assign');
  const report=()=>tx`INSERT INTO crm_account_reports(account_id,reporter_email,note) VALUES(${filtered.id},'seller@example.com','Cerró hace un año') RETURNING id`;
  const [firstReport]=await report();
  await expectError(report,'23505','one pending report per business and reporter');
  await tx`UPDATE crm_account_reports SET status='dismissed',decided_at=now() WHERE id=${firstReport.id}`;
  await report();
  const notice=(kind,day)=>tx`INSERT INTO crm_notices(user_email,kind,title,day) VALUES('seller@example.com',${kind},'Aviso',${day})`;
  await notice('tasks_today','2026-12-02');
  await expectError(()=>notice('tasks_today','2026-12-02'),'23505','one daily notice per user, kind and day');
  await notice('tasks_today','2026-12-03');
  await notice('business_replied','2026-12-02');await notice('business_replied','2026-12-02');
  await expectError(()=>notice('sequence_stopped',null),'23514','unknown notice kind');
  assert.deepEqual((await tx`SELECT notice_preferences FROM users WHERE email='seller@example.com'`)[0].notice_preferences,{},'notice preferences default to empty (all on)');
  await expectError(()=>tx`INSERT INTO crm_account_notes(account_id,author_email,body) VALUES(${filtered.id},'seller@example.com','   ')`,'23514','blank note');
  await tx`INSERT INTO crm_account_notes(account_id,author_email,body) VALUES(${filtered.id},'seller@example.com','Atiende a la tarde')`;
  const material=kind=>tx`INSERT INTO crm_sales_materials(id,title,kind,source,created_by_email) VALUES(gen_random_uuid(),'Plantilla para redes',${kind},'url','admin@example.com')`;
  await material('social');
  await expectError(()=>material('poster'),'23514','unknown material kind');
  const live=await tx`SELECT c.relname,t.tgname FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=${schema} AND NOT t.tgisinternal AND c.relname IN ('crm_account_sales','crm_account_notes','crm_business_requests','crm_account_reports','crm_notices','crm_task_postponements') ORDER BY 1,2`;
  assert.deepEqual(live.map(r=>`${r.relname}.${r.tgname}`),['crm_account_notes.crm_account_notes_live','crm_account_reports.crm_account_reports_live','crm_account_reports.resource_audit','crm_account_sales.crm_account_sales_live','crm_business_requests.crm_business_requests_live','crm_business_requests.resource_audit','crm_notices.crm_notices_live','crm_task_postponements.crm_task_postponements_live']);

  console.log('072: new indexes are created and usable');
  await tx.unsafe(files['072']);
  const created=(await tx`SELECT indexname FROM pg_indexes WHERE schemaname=${schema} AND indexname IN ('crm_messages_account_sent','crm_tasks_kind_pending','crm_accounts_owner_status','crm_accounts_unverified','crm_tasks_account_pending_idx','crm_activities_account_occurred_idx') ORDER BY 1`).map(r=>r.indexname);
  assert.deepEqual(created,['crm_accounts_owner_status','crm_accounts_unverified','crm_activities_account_occurred_idx','crm_messages_account_sent','crm_tasks_account_pending_idx','crm_tasks_kind_pending']);

  console.log('074: without a carry-over table (CI, new database) it changes nothing');
  await tx.unsafe(files['073']);
  const accountsBefore=await tx`SELECT id,status,deleted_at,merged_into_id FROM crm_accounts ORDER BY id`;
  await tx.unsafe(files['074']);
  assert.deepEqual(await tx`SELECT id,status,deleted_at,merged_into_id FROM crm_accounts ORDER BY id`,accountsBefore);
  assert.equal(await inSchema('spec111_carryover'),false);
  assert.equal(await inSchema('spec111_carryover_done'),false);
  throw rollback;
 }).catch(error=>{if(error!==rollback)throw error;});
 // EXPLAIN runs on the migrated public schema: an index built in the same transaction as HOT updates of its table (the isolated replay)
 // can be invisible to that transaction (indcheckxmin), so the planner checks need indexes committed by the migration runner.
 await database.begin(async tx=>{
  await tx.unsafe('SET LOCAL search_path TO public');
  await tx`INSERT INTO crm_accounts(nombre,status,verified_at) SELECT 'Volumen '||g,CASE WHEN g%2=0 THEN 'contacted' ELSE 'new' END,now() FROM generate_series(1,3000) g`;
  await tx.unsafe('ANALYZE crm_accounts; ANALYZE crm_tasks; ANALYZE crm_messages; SET LOCAL enable_seqscan=off');
  const plan=async query=>(await tx.unsafe(`EXPLAIN ${query}`)).map(r=>r['QUERY PLAN']).join('\n');
  assert.match(await plan(`SELECT id FROM crm_accounts WHERE assigned_user_email='seller@example.com' AND deleted_at IS NULL AND merged_into_id IS NULL AND archived_at IS NULL`),/crm_accounts_owner_status/);
  assert.match(await plan(`SELECT id FROM crm_accounts WHERE assigned_user_email='seller@example.com' AND verified_at IS NULL AND deleted_at IS NULL`),/crm_accounts_unverified/);
  assert.match(await plan(`SELECT id FROM crm_tasks WHERE account_id=1 AND kind='retake' AND status='pending' AND deleted_at IS NULL AND kind IN ('next_contact','retake') AND due_date<='2026-12-02'`),/crm_tasks_kind_pending/);
  assert.match(await plan(`SELECT id FROM crm_messages WHERE account_id=1 AND status IN ('manual_sent','accepted','delivery_confirmed','replied') ORDER BY coalesce(completed_at,created_at) DESC LIMIT 1`),/crm_messages_account_sent/);
  throw rollback;
 });
}catch(error){if(error!==rollback)throw error;}finally{await database.end();}
console.log('Spec 111 migrations: guard (activity, trash, restrictions), drops, status conversion, CHECKs, client sync, audit origin/actor_role, general tasks, postponements, communications, partial uniques, live triggers, indexes and the 074 no-op passed');
