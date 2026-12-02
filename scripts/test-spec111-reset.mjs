import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';
import {GUARD_TABLES,ResetAbort,businessGroups,runReset} from './lib/spec111Reset.mjs';

// Spec 111 Fase 7 (T-701): replays 001–066 in an isolated schema, loads synthetic activity, runs the reset core (dry run, wrong
// expectations, execute, second run) and then applies 067–072 on the result. Everything rolls back; no real data is touched.
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable database');
const database=postgres(process.env.DATABASE_URL,{max:1,prepare:false,onnotice:()=>{},path:process.env.CRM_TEST_DATABASE_SOCKET});
const rollback=new Error('intentional test rollback');
const spec111=['067_spec111_drop_managements.sql','068_spec111_business_status.sql','069_spec111_tasks_activities.sql','070_spec111_business_workflow.sql','071_spec111_sales_material_social.sql','072_spec111_indexes.sql'];
try{
 await database.begin(async tx=>{
  const schema='spec111_reset_'+Date.now();
  await tx.unsafe(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public`);
  console.log('Applying migrations 001–066 to an isolated schema');
  for(const name of (await readdir('migrations')).filter(n=>n.endsWith('.sql')&&n<'067').sort())await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  const count=async table=>Number((await tx.unsafe(`SELECT count(*) AS n FROM ${table}`))[0].n);
  const savepoint=async(fn)=>{await tx.unsafe('SAVEPOINT s');try{return await fn();}finally{await tx.unsafe('ROLLBACK TO SAVEPOINT s');await tx.unsafe('RELEASE SAVEPOINT s');}};

  // Synthetic data on the 066 schema.
  await tx`INSERT INTO users(email,display_name,role) VALUES('seller@example.com','Vendedora','user'),('admin@example.com','Admin','admin')`;
  const [filtered,managed,client,plain,archived,trashed,mergedSource,mergeTarget]=await tx`INSERT INTO crm_accounts(nombre,ciudad,assigned_user_email,review_status,do_not_contact) VALUES
   ('Filtrado','Colón','seller@example.com','filtered',true),('Con gestión','Colón','seller@example.com',NULL,false),('Cliente filtrado','Colón','seller@example.com','filtered',false),
   ('Sin filtrar','Colón',NULL,NULL,false),('Archivado filtrado','Colón','seller@example.com','filtered',false),('En papelera','Colón',NULL,'filtered',false),
   ('Fusionado','Colón',NULL,NULL,false),('Destino','Colón','seller@example.com','filtered',false) RETURNING id`;
  await tx`UPDATE crm_accounts SET status='in_management' WHERE id=${managed.id}`;
  await tx`UPDATE crm_accounts SET is_client=true WHERE id=${client.id}`;
  await tx`UPDATE crm_accounts SET archived_at=now() WHERE id=${archived.id}`;
  await tx`UPDATE crm_accounts SET deleted_at=now() WHERE id=${trashed.id}`;
  await tx`UPDATE crm_accounts SET merged_into_id=${mergeTarget.id} WHERE id=${mergedSource.id}`;
  const [ana,old,pepe]=await tx`INSERT INTO crm_contacts(account_id,name) VALUES(${managed.id},'Ana'),(${managed.id},'Persona borrada'),(${plain.id},'Pepe') RETURNING id`;
  await tx`UPDATE crm_contacts SET deleted_at=now() WHERE id=${old.id}`;
  const [lead]=await tx`INSERT INTO leads(account_id,nombre,opportunity_name,tipo,ciudad,estado,assigned_user_email) VALUES(${managed.id},'Con gestión','Gestión','Alojamiento','Colón','Cargado','seller@example.com') RETURNING id`;
  await tx`INSERT INTO lead_notes(lead_id,note) VALUES(${lead.id},'Nota de gestión')`;
  const [task]=await tx`INSERT INTO crm_tasks(account_id,lead_id,title,type_id,due_date) VALUES(${managed.id},${lead.id},'Llamar','call',current_date) RETURNING id`;
  await tx`INSERT INTO crm_activities(account_id,lead_id,task_id,title,type_id,occurred_at) VALUES(${managed.id},${lead.id},${task.id},'Llamada','call',now())`;
  await tx`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status) VALUES(${randomUUID()},${managed.id},${managed.id},'whatsapp','+5493442000000','seller@example.com','manual_sent')`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,channel,reason,actor_email) VALUES(${filtered.id},'all','fixture','admin@example.com')`;
  await tx`INSERT INTO crm_verticals(name) VALUES('Alojamiento') ON CONFLICT DO NOTHING`;
  await tx`INSERT INTO crm_account_classifications(account_id,tipo) VALUES(${managed.id},'Alojamiento'),(${plain.id},'Alojamiento')`;
  const [keptGroup,brokenGroup]=await tx`INSERT INTO crm_account_seller_groups(created_by) VALUES('admin@example.com'),('admin@example.com') RETURNING id`;
  await tx`INSERT INTO crm_account_seller_group_members(group_id,account_id,added_by) VALUES(${keptGroup.id},${filtered.id},'admin@example.com'),(${keptGroup.id},${client.id},'admin@example.com'),(${brokenGroup.id},${managed.id},'admin@example.com'),(${brokenGroup.id},${plain.id},'admin@example.com')`;
  await tx`INSERT INTO crm_data_evidence(account_id,original_account_id,contact_id,field,source,validity,actor_email) VALUES
   (${managed.id},${managed.id},${ana.id},'telefono','fixture','valid','admin@example.com'),(${managed.id},${managed.id},${old.id},'telefono','fixture','valid','admin@example.com'),(${plain.id},${plain.id},${pepe.id},'telefono','fixture','valid','admin@example.com')`;
  const [accountDocument,generalDocument]=[randomUUID(),randomUUID()];
  await tx`INSERT INTO crm_documents(id,account_id,original_account_id,owner_email,title,type) VALUES(${accountDocument},${managed.id},${managed.id},'seller@example.com','Propuesta','proposal'),(${generalDocument},NULL,NULL,'admin@example.com','Tarifario','general')`;
  await tx`INSERT INTO crm_document_versions(id,document_id,version,actor_email,url) VALUES(${randomUUID()},${accountDocument},1,'seller@example.com','https://example.com/a'),(${randomUUID()},${generalDocument},1,'admin@example.com','https://example.com/b')`;
  await tx`INSERT INTO crm_instagram_threads(viewer_username,username,thread_id,proof) VALUES('hospeda','cabanas','123','header')`;
  await tx`INSERT INTO crm_account_merges(source_id,destination_id,snapshot,selections,reason,actor_email) VALUES(${mergedSource.id},${mergeTarget.id},'{}','{}','fixture','admin@example.com')`;
  const generalJournal=await count(`crm_resource_journal WHERE entity='crm_documents' AND entity_id='${generalDocument}'`);
  const usersBefore=await count('users');

  console.log('Group counts match the runbook query');
  const groups=await businessGroups({tx});
  assert.deepEqual({keep:groups.keep,delete:groups.delete,keepArchived:groups.keepArchived,keepClients:groups.keepClients,keepDnc:groups.keepDnc},{keep:5,delete:3,keepArchived:1,keepClients:1,keepDnc:1});

  console.log('Dry run inside a savepoint changes nothing');
  const dry=await savepoint(()=>runReset({tx}));
  assert.equal(dry.remaining.accounts,5);
  assert.equal(await count('crm_accounts'),8);assert.equal(await count('leads'),1);

  console.log('Wrong expectations abort before deleting');
  await assert.rejects(savepoint(()=>runReset({tx,expectKeep:4,expectDelete:3})),error=>error instanceof ResetAbort&&/se esperaban 4/.test(error.message));
  await assert.rejects(savepoint(()=>runReset({tx,expectKeep:5,expectDelete:9})),ResetAbort);

  console.log('Execute keeps K and empties every activity table');
  const done=await runReset({tx,expectKeep:5,expectDelete:3});
  assert.deepEqual(done.steps.crm_accounts,3);
  const kept=new Map((await tx`SELECT id::text,nombre,archived_at IS NOT NULL AS archived,is_client,do_not_contact FROM crm_accounts`).map(r=>[r.id,r]));
  assert.deepEqual([...kept.keys()].sort(),[filtered,managed,client,archived,mergeTarget].map(r=>String(r.id)).sort());
  assert.equal(kept.get(String(archived.id)).archived,true,'archived businesses in K stay archived');
  assert.equal(kept.get(String(client.id)).is_client,true,'a client stays client (provisional Q1)');
  assert.equal(kept.get(String(filtered.id)).do_not_contact,true,'do_not_contact is kept');
  for(const table of GUARD_TABLES)assert.equal(await count(table),0,`${table} emptied`);
  assert.deepEqual((await tx`SELECT name FROM crm_contacts ORDER BY name`).map(r=>r.name),['Ana'],'only live people of K remain');
  assert.equal(await count('crm_account_classifications'),1);
  assert.deepEqual((await tx`SELECT id::text FROM crm_account_seller_groups`).map(r=>r.id),[String(keptGroup.id)],'a group left with one member is deleted');
  assert.equal(await count('crm_data_evidence'),1,'evidence of K on live people stays');
  assert.deepEqual((await tx`SELECT id::text FROM crm_documents`).map(r=>r.id),[generalDocument],'documents without business stay');
  assert.equal(await count('crm_document_versions'),1);
  assert.equal(await count('crm_instagram_threads'),0);
  assert.equal(await count(`crm_resource_journal WHERE entity='crm_documents' AND entity_id='${generalDocument}'`),generalJournal,'journal of kept documents stays');
  assert.equal(await count(`crm_resource_journal WHERE entity='crm_messages'`),0);
  assert.equal(await count('users'),usersBefore,'users untouched');
  const triggers=await tx`SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname=${schema} AND NOT t.tgisinternal AND t.tgenabled='D'`;
  assert.equal(triggers[0].n,0,'user triggers are enabled again');

  console.log('A second run is idempotent');
  const again=await runReset({tx,expectKeep:5,expectDelete:0});
  assert.equal(again.remaining.accounts,5);

  console.log('Migrations 067–072 apply on the result');
  for(const name of spec111)await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  const after=await tx`SELECT id::text,status,verified_at IS NOT NULL AS verified,archived_at IS NOT NULL AS archived FROM crm_accounts ORDER BY id`;
  assert.equal(after.length,5);
  assert.ok(after.every(r=>r.verified),'every kept business is verified');
  assert.equal(after.find(r=>r.id===String(client.id)).status,'client');
  assert.ok(after.filter(r=>r.id!==String(client.id)).every(r=>r.status==='new'));
  assert.equal(after.find(r=>r.id===String(archived.id)).archived,true);
  throw rollback;
 });
}catch(error){
 if(error!==rollback)throw error;
 console.log('Spec 111 reset: OK (rolled back)');
}finally{
 await database.end();
}
