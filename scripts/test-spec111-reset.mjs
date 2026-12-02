import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';
import {GUARD_TABLES,ResetAbort,businessGroups,findComarca,runReset} from './lib/spec111Reset.mjs';
import {runResetCli} from './lib/spec111ResetCli.mjs';

// Spec 111 Fase 7 (T-701), owner rule of 2026-12-02: replays 001–066 in an isolated schema, loads synthetic businesses (trash, merged,
// archived, client, filtered, untouched, «La Comarca») with activity and business history, runs the reset core (La Comarca lookup,
// dry run, wrong expectations, execute, resume, new flags) and applies 067–074 on the result; everything rolls back. A second part
// runs the real CLI (dry-run ROLLBACK and execute) on a committed throwaway schema that is dropped at the end. No real data is touched.
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable database');
const socket=process.env.CRM_TEST_DATABASE_SOCKET;
const database=postgres(process.env.DATABASE_URL,{max:1,prepare:false,onnotice:()=>{},path:socket});
const rollback=new Error('intentional test rollback');
const migrations=(await readdir('migrations')).filter(n=>n.endsWith('.sql')).sort();
const before067=migrations.filter(n=>n<'067');
const spec111=migrations.filter(n=>/^0(6[7-9]|7[0-4])_spec111_/.test(n));
assert.equal(spec111.length,8,'migrations 067–074');
const omit=(row,keys)=>Object.fromEntries(Object.entries(row).filter(([k])=>!keys.includes(k)));
const byId=rows=>Object.fromEntries(rows.map(r=>[r.row.id??r.row.fingerprint,r.row]));
try{
 await database.begin(async tx=>{
  const schema='spec111_reset_'+Date.now();
  await tx.unsafe(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public`);
  console.log('Applying migrations 001–066 to an isolated schema');
  for(const name of before067)await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  const count=async table=>Number((await tx.unsafe(`SELECT count(*) AS n FROM ${table}`))[0].n);
  const savepoint=async(fn)=>{await tx.unsafe('SAVEPOINT s');try{return await fn();}finally{await tx.unsafe('ROLLBACK TO SAVEPOINT s');await tx.unsafe('RELEASE SAVEPOINT s');}};
  const ids=rows=>rows.map(r=>String(r.id));
  const disabledTriggers=async()=>(await tx`SELECT count(*)::int AS n FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace s ON s.oid=c.relnamespace WHERE s.nspname=${schema} AND NOT t.tgisinternal AND t.tgenabled='D'`)[0].n;

  // Businesses on the 066 schema.
  const [seller]=await tx`INSERT INTO users(email,display_name,role) VALUES('seller@example.com','Vendedora','user'),('admin@example.com','Admin','admin') RETURNING id`;
  const accounts=await tx`INSERT INTO crm_accounts(nombre,ciudad,assigned_user_email,review_status,do_not_contact,referred_to_leandro) VALUES
   ('Filtrado','Colón','seller@example.com','filtered',true,true),('Con gestión','Colón','seller@example.com',NULL,false,false),
   ('Cliente filtrado','Colón','seller@example.com','filtered',false,false),('Nunca tocado','Colón',NULL,NULL,false,false),
   ('Archivado filtrado','Colón','seller@example.com','filtered',false,false),('En papelera','Colón',NULL,'filtered',false,false),
   ('Fusionado','Colón',NULL,NULL,false,false),('Destino','Colón','seller@example.com','filtered',false,false),
   ('Cabañas La Cómarca','Colón','seller@example.com',NULL,false,false),('La Comarca','Colón',NULL,NULL,false,false),
   ('LA COMARCA duplicado','Colón',NULL,NULL,false,false) RETURNING id`;
  const [filtered,managed,client,plain,archived,trashed,mergedSource,mergeTarget,comarca,comarcaTrashed,comarcaMerged]=accounts;
  const comarcaId=String(comarca.id);
  await tx`UPDATE crm_accounts SET status='in_management' WHERE id=${managed.id}`;
  await tx`UPDATE crm_accounts SET status='reviewed' WHERE id=${comarca.id}`;
  await tx`UPDATE crm_accounts SET is_client=true WHERE id=${client.id}`;
  await tx`UPDATE crm_accounts SET archived_at=now() WHERE id=${archived.id}`;
  const [ana,old,pepe,tita,marta,mario]=await tx`INSERT INTO crm_contacts(account_id,name) VALUES(${managed.id},'Ana'),(${managed.id},'Persona borrada'),
   (${plain.id},'Pepe'),(${trashed.id},'Tita'),(${comarca.id},'Marta'),(${mergedSource.id},'Mario') RETURNING id`;
  await tx`UPDATE crm_contacts SET deleted_at=now() WHERE id=${old.id}`;

  // Activity on several businesses, La Comarca included.
  const [lead,comarcaLead]=await tx`INSERT INTO leads(account_id,nombre,opportunity_name,tipo,ciudad,estado,assigned_user_email) VALUES
   (${managed.id},'Con gestión','Gestión','Alojamiento','Colón','Cargado','seller@example.com'),(${comarca.id},'La Comarca','Gestión','Alojamiento','Colón','Cargado','seller@example.com') RETURNING id`;
  await tx`INSERT INTO lead_notes(lead_id,note) VALUES(${lead.id},'Nota de gestión'),(${comarcaLead.id},'Nota de La Comarca')`;
  const [task]=await tx`INSERT INTO crm_tasks(account_id,lead_id,title,type_id,due_date) VALUES(${managed.id},${lead.id},'Llamar','call',current_date) RETURNING id`;
  const [comarcaTask]=await tx`INSERT INTO crm_tasks(account_id,lead_id,title,type_id,due_date) VALUES(${comarca.id},${comarcaLead.id},'Seguir','call',current_date) RETURNING id`;
  await tx`INSERT INTO crm_activities(account_id,lead_id,task_id,title,type_id,occurred_at) VALUES(${managed.id},${lead.id},${task.id},'Llamada','call',now())`;
  const [comarcaActivity]=await tx`INSERT INTO crm_activities(account_id,lead_id,task_id,title,type_id,occurred_at) VALUES(${comarca.id},${comarcaLead.id},${comarcaTask.id},'Charla','call',now()) RETURNING id`;
  const [outbox,outboxUnknown]=await tx`INSERT INTO email_outbox(lead_id,recipient_email,sender_email,sender_name,subject,html_body,text_body,status,sent_at) VALUES
   (${comarcaLead.id},'reservas@comarca.example','seller@example.com','Vendedora','Propuesta','<p>Hola</p>','Hola','sent',now()),
   (NULL,'reservas@comarca.example','seller@example.com','Vendedora','Re: Propuesta','<p>Va</p>','Va','unknown',NULL),
   (NULL,'otro@example.com','seller@example.com','Vendedora','Otro','<p>x</p>','x','sent',now()) RETURNING id`;
  const otherOutbox=(await tx`SELECT max(id) AS id FROM email_outbox`)[0];
  const [whatsapp,email,unknownMessage,draft,failed,dupMessage,otherMessage]=Array.from({length:7},()=>randomUUID());
  await tx`INSERT INTO crm_messages(id,account_id,original_account_id,lead_id,channel,recipient,owner_email,status,body,template_snapshot,activity_id,task_id,created_at) VALUES
   (${whatsapp},${comarca.id},${comarca.id},${comarcaLead.id},'whatsapp','+5493442000001','seller@example.com','manual_sent','Hola Marta, te paso la propuesta',
    ${tx.json({finalBody:'Hola Marta',vars:{nombre:'Marta',lista:[1,{b:2}]}})},${comarcaActivity.id},${comarcaTask.id},now()-interval '3 days')`;
  await tx`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,body,created_at) VALUES
   (${draft},${comarca.id},${comarca.id},'whatsapp','+5493442000001','seller@example.com','draft','Borrador',now()),
   (${failed},${comarca.id},${comarca.id},'whatsapp','+5493442000001','seller@example.com','failed','Falló',now()),
   (${dupMessage},${comarcaMerged.id},${comarcaMerged.id},'whatsapp','+5493442000002','seller@example.com','replied','Mensaje del duplicado',now()-interval '5 days'),
   (${otherMessage},${managed.id},${managed.id},'whatsapp','+5493442000000','seller@example.com','manual_sent','Otro negocio',now())`;
  await tx`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,subject,body,outbox_id,created_at) VALUES
   (${email},${comarca.id},${comarca.id},'email','reservas@comarca.example','seller@example.com','accepted','Propuesta','Hola',${outbox.id},now()-interval '2 days'),
   (${unknownMessage},${comarca.id},${comarca.id},'email','reservas@comarca.example','seller@example.com','unknown','Re: Propuesta','Va',${outboxUnknown.id},now()-interval '6 hours')`;
  const [inboundReply,inboundWhatsapp,otherInbound]=[randomUUID(),randomUUID(),randomUUID()];
  await tx`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,lead_id,contact_id,linked_message_id,match_method,from_address,from_name,subject,text_body,headers,attachments,received_at,status,source) VALUES
   (${inboundReply},'email','<r1@comarca>',${comarca.id},${comarcaLead.id},${marta.id},${email},'in_reply_to','reservas@comarca.example','Marta','Re: Propuesta','Nos interesa',
    ${tx.json({'message-id':'<r1@comarca>',received:[{by:'mx',at:'2026-11-30'}]})},${tx.json([{name:'tarifas.pdf',size:1234}])},now()-interval '1 day','registered','email_worker'),
   (${inboundWhatsapp},'whatsapp','wa-1',${comarca.id},NULL,${marta.id},NULL,'phone','+5493442000001','Marta','','¿Qué incluye?','{}','[]',now()-interval '12 hours','pending_review','userscript'),
   (${otherInbound},'whatsapp','wa-2',${managed.id},NULL,NULL,NULL,'phone','+5493442000000','','','Hola','{}','[]',now(),'registered','userscript')`;
  await tx`UPDATE email_outbox SET inbound_message_id=${inboundReply} WHERE id IN (${outbox.id},${outboxUnknown.id})`;
  await tx`INSERT INTO crm_email_events(fingerprint,message_id,recipient,event,occurred_at,payload,outbox_id) VALUES
   ('ev-kept','<m1@hospeda>','reservas@comarca.example','delivered',now()-interval '2 days',${tx.json({event:'delivered',meta:{ip:'1.2.3.4',tags:['a','b']}})},${outbox.id}),
   ('ev-other','<m2@hospeda>','otro@example.com','delivered',now(),'{}',${otherOutbox.id})`;
  await tx`INSERT INTO crm_communication_reads(user_id,account_id,last_seen_at) VALUES(${seller.id},${comarca.id},now()),(${seller.id},${managed.id},now())`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,channel,reason,actor_email) VALUES(${filtered.id},'all','fixture','admin@example.com')`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,contact_id,channel,reason,actor_email) VALUES(${trashed.id},${tita.id},'email','pidió no recibir correos','admin@example.com')`;
  await tx`INSERT INTO crm_contact_restrictions(account_id,lead_id,channel,reason,actor_email) VALUES(${managed.id},${lead.id},'whatsapp','pidió no recibir WhatsApp','admin@example.com'),(${mergedSource.id},${lead.id},'all','gestión vieja','admin@example.com')`;
  await tx`INSERT INTO crm_verticals(name) VALUES('Alojamiento') ON CONFLICT DO NOTHING`;
  await tx`INSERT INTO crm_account_classifications(account_id,tipo) VALUES(${managed.id},'Alojamiento'),(${plain.id},'Alojamiento'),(${trashed.id},'Alojamiento')`;
  const [group]=await tx`INSERT INTO crm_account_seller_groups(created_by) VALUES('admin@example.com') RETURNING id`;
  await tx`INSERT INTO crm_account_seller_group_members(group_id,account_id,added_by) VALUES(${group.id},${filtered.id},'admin@example.com'),(${group.id},${plain.id},'admin@example.com')`;
  await tx`INSERT INTO crm_data_evidence(account_id,original_account_id,contact_id,lead_id,field,source,validity,actor_email) VALUES
   (${managed.id},${managed.id},${ana.id},${lead.id},'telefono','fixture','valid','admin@example.com'),(${managed.id},${managed.id},${old.id},NULL,'telefono','fixture','valid','admin@example.com'),
   (${plain.id},${plain.id},${pepe.id},NULL,'telefono','fixture','valid','admin@example.com'),(${trashed.id},${trashed.id},${tita.id},NULL,'telefono','fixture','valid','admin@example.com'),
   (${mergedSource.id},${mergedSource.id},${mario.id},NULL,'email','fixture','valid','admin@example.com')`;
  const [accountDocument,generalDocument,libraryDocument]=[randomUUID(),randomUUID(),randomUUID()];
  await tx`INSERT INTO crm_documents(id,account_id,original_account_id,owner_email,title,type,library) VALUES(${accountDocument},${managed.id},${managed.id},'seller@example.com','Propuesta','proposal',false),
   (${generalDocument},NULL,NULL,'admin@example.com','Tarifario','general',false),(${libraryDocument},${managed.id},${managed.id},'admin@example.com','Folleto','general',true)`;
  await tx`INSERT INTO crm_document_versions(id,document_id,version,actor_email,url) VALUES(${randomUUID()},${accountDocument},1,'seller@example.com','https://example.com/a'),
   (${randomUUID()},${generalDocument},1,'admin@example.com','https://example.com/b'),(${randomUUID()},${libraryDocument},1,'admin@example.com','https://example.com/c')`;
  await tx`INSERT INTO crm_instagram_threads(viewer_username,username,thread_id,proof) VALUES('hospeda','cabanas','123','header')`;

  // Business history: a filter change, a merge, an archive and a phone change.
  await tx`INSERT INTO crm_commercial_journal(account_id,action,actor_email,actor_name,metadata) VALUES
   (${filtered.id},'account_updated','admin@example.com','Admin','{"before":{"review_status":null},"after":{"review_status":"filtered"}}'),
   (${mergeTarget.id},'account_merged','admin@example.com','Admin',${tx.json({sourceId:String(mergedSource.id)})}),
   (${archived.id},'account_updated','seller@example.com','Vendedora','{"before":{"archived_at":null},"after":{"archived_at":"2026-11-01T12:00:00Z"}}'),
   (${comarca.id},'account_updated','seller@example.com','Vendedora','{"before":{"telefono":"3442 000000"},"after":{"telefono":"3442 000001"}}'),
   (${filtered.id},'contact_policy','admin@example.com','Admin','{"before":{"do_not_contact":false},"after":{"do_not_contact":true},"origin":"manual"}')`;
  // Trash and merge flags last: the merged-business guard of 009 blocks writes on a merged business.
  await tx`UPDATE crm_accounts SET deleted_at=now(),deleted_by_email='admin@example.com',deletion_reason='duplicado' WHERE id IN (${trashed.id},${comarcaTrashed.id})`;
  await tx`UPDATE crm_accounts SET merged_into_id=${mergeTarget.id},merged_at=now() WHERE id=${mergedSource.id}`;
  await tx`UPDATE crm_accounts SET merged_into_id=${comarca.id},merged_at=now() WHERE id=${comarcaMerged.id}`;
  await tx`INSERT INTO crm_account_merges(source_id,destination_id,snapshot,selections,reason,actor_email) VALUES
   (${mergedSource.id},${mergeTarget.id},${tx.json({relations:{classifications:[{tipo:'Alojamiento',subtipo:null}]},destination:{nombre:'Destino'}})},'{}','fixture','admin@example.com'),
   (${comarcaMerged.id},${comarca.id},${tx.json({relations:{contacts:[]}})},${tx.json({telefono:'source'})},'duplicado','admin@example.com')`;

  // Originals, compared column by column after 067–074.
  const keptMessages=[whatsapp,email,unknownMessage,dupMessage];
  const original={
   messages:byId(await tx`SELECT to_jsonb(m) AS row FROM crm_messages m WHERE id IN ${tx(keptMessages)}`),
   inbound:byId(await tx`SELECT to_jsonb(i) AS row FROM crm_inbound_messages i WHERE id IN ${tx([inboundReply,inboundWhatsapp])}`),
   outbox:byId(await tx`SELECT to_jsonb(o) AS row FROM email_outbox o WHERE id IN ${tx([outbox.id,outboxUnknown.id])}`),
   events:byId(await tx`SELECT to_jsonb(e) AS row FROM crm_email_events e WHERE fingerprint='ev-kept'`),
   merges:byId(await tx`SELECT to_jsonb(m) AS row FROM crm_account_merges m`),
   journal:(await tx`SELECT id::text,action FROM crm_commercial_journal ORDER BY id`).map(r=>[r.id,r.action]),
   people:(await tx`SELECT id::text,account_id::text,name,deleted_at IS NOT NULL AS deleted FROM crm_contacts ORDER BY id`),
   evidence:(await tx`SELECT id::text,account_id::text,contact_id::text FROM crm_data_evidence ORDER BY id`),
   restrictions:(await tx`SELECT id::text,account_id::text,contact_id::text,channel FROM crm_contact_restrictions ORDER BY id`),
  };
  const generalJournal=await count(`crm_resource_journal WHERE entity='crm_documents' AND entity_id IN ('${generalDocument}','${libraryDocument}')`);
  const usersBefore=await count('users');

  console.log('Group counts and La Comarca lookup');
  const {mapping,byOwner,...counts}=await businessGroups({tx});
  assert.deepEqual(counts,{total:11,trash:2,merged:2,archived:1,clients:1,filtered:6,verified:7,dnc:1,referred:1});
  assert.equal(mapping.reduce((n,r)=>n+r.n,0),11);
  assert.ok(byOwner['seller@example.com']>0);
  const found=await findComarca({tx});
  assert.equal(found.id,comarcaId,'accent-insensitive; the merged duplicate stands for La Comarca, the trashed one is ignored');
  assert.match(found.listing,/en papelera/);assert.match(found.listing,/fusionado en #/);

  console.log('Zero or two live «La Comarca» abort; --comarca-id resolves an ambiguous match');
  await assert.rejects(savepoint(async()=>{await tx`UPDATE crm_accounts SET deleted_at=now() WHERE id=${comarca.id}`;await runReset({tx});}),
   error=>error instanceof ResetAbort&&/hay 0/.test(error.message));
  await savepoint(async()=>{
   const [other]=await tx`INSERT INTO crm_accounts(nombre,ciudad) VALUES('Hostería la comarca','Colón') RETURNING id`;
   await assert.rejects(runReset({tx}),error=>error instanceof ResetAbort&&/hay 2/.test(error.message)&&/Hostería la comarca/.test(error.message)&&/--comarca-id/.test(error.message));
   assert.equal((await findComarca({tx,comarcaId:String(comarcaMerged.id)})).id,comarcaId,'a merged match resolves to the business that absorbed it');
   assert.equal((await findComarca({tx,comarcaId:String(other.id)})).id,String(other.id));
   await assert.rejects(findComarca({tx,comarcaId:String(plain.id)}),error=>error instanceof ResetAbort&&/no es una de las coincidencias/.test(error.message));
  });

  console.log('La Comarca merged into another business: its conversation follows the absorbing business');
  await savepoint(async()=>{
   const [rio]=await tx`INSERT INTO crm_accounts(nombre,ciudad) VALUES('Complejo Río','Colón') RETURNING id`;
   await tx`UPDATE crm_accounts SET merged_into_id=${rio.id} WHERE id=${comarca.id}`;
   const moved=await runReset({tx});
   assert.equal(moved.comarca.id,String(rio.id));
   assert.equal(moved.carried.crm_messages,4,'messages of La Comarca and of its duplicate are kept');
  });

  console.log('Inconsistent merge records abort in the dry run');
  await assert.rejects(savepoint(async()=>{await tx`UPDATE crm_account_merges SET destination_id=${plain.id} WHERE source_id=${mergedSource.id}`;await runReset({tx});}),
   error=>error instanceof ResetAbort&&/Fusiones inconsistentes/.test(error.message));

  console.log('Dry run inside a savepoint changes nothing');
  const dry=await savepoint(()=>runReset({tx}));
  assert.equal(dry.remaining.accounts,11);
  assert.deepEqual(dry.carried,{crm_accounts:4,crm_account_merges:2,crm_commercial_journal:original.journal.length,email_outbox:2,crm_email_events:1,crm_messages:4,crm_inbound_messages:2});
  assert.equal(dry.deleted.crm_messages,3,'draft, failed and the other business message');
  assert.equal(dry.deleted.crm_inbound_messages,1);
  assert.equal(dry.deleted.email_outbox,1);
  assert.equal(dry.deleted.crm_email_events,1);
  assert.equal(dry.deleted.leads,2);
  assert.equal(dry.deleted.crm_documents,1,'only the non-library business document');
  assert.equal(dry.deleted.crm_communication_reads,1,'La Comarca keeps its read marker');
  assert.equal(await count('crm_accounts WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL'),4);
  assert.equal(await count('crm_messages'),7);
  assert.equal((await tx`SELECT to_regclass('spec111_carryover') AS r`)[0].r,null,'no carry-over table left by the dry run');

  console.log('Wrong expectations abort and save nothing');
  await assert.rejects(savepoint(()=>runReset({tx,expectBusinesses:10})),error=>error instanceof ResetAbort&&/se esperaban 10/.test(error.message));
  await assert.rejects(savepoint(()=>runReset({tx,expectComarca:String(plain.id)})),error=>error instanceof ResetAbort&&/La Comarca/.test(error.message));
  await assert.rejects(savepoint(()=>runReset({tx,expectDeleted:{...dry.deleted,leads:3},expectCarried:dry.carried})),error=>error instanceof ResetAbort&&/Filas a borrar/.test(error.message));
  await assert.rejects(savepoint(()=>runReset({tx,expectDeleted:dry.deleted,expectCarried:{...dry.carried,crm_messages:3}})),error=>error instanceof ResetAbort&&/Filas a conservar/.test(error.message));
  assert.equal(await count('leads'),2);

  console.log('Execute: no business deleted, activity gone, history and La Comarca messages parked');
  const done=await runReset({tx,expectBusinesses:11,expectComarca:comarcaId,expectDeleted:dry.deleted,expectCarried:dry.carried});
  assert.equal(await count('crm_accounts'),11,'every business stays');
  for(const table of GUARD_TABLES)assert.equal(await count(table),0,`${table} empty for the 067 guard`);
  assert.equal(await count('crm_accounts WHERE deleted_at IS NOT NULL OR merged_into_id IS NOT NULL'),0);
  assert.equal(await count('crm_contact_restrictions WHERE lead_id IS NOT NULL'),0,'restrictions unlinked from managements');
  assert.equal(await count('crm_data_evidence WHERE lead_id IS NOT NULL'),0,'evidence unlinked from managements');
  assert.deepEqual((await tx`SELECT id::text FROM crm_documents ORDER BY title`).map(r=>r.id),[libraryDocument,generalDocument],'library and general documents stay');
  assert.equal(await count('crm_document_versions'),2);
  assert.equal(await count('crm_instagram_threads'),0);
  assert.deepEqual((await tx`SELECT account_id::text FROM crm_communication_reads`).map(r=>r.account_id),[comarcaId]);
  assert.equal(await count(`crm_resource_journal WHERE entity='crm_documents' AND entity_id IN ('${generalDocument}','${libraryDocument}')`),generalJournal,'journal of kept documents stays');
  assert.equal(await count('users'),usersBefore,'users untouched');
  assert.equal(await disabledTriggers(),0,'user triggers are enabled again');

  console.log('A stale carry-over aborts without --resume; --resume validates it');
  await assert.rejects(savepoint(()=>runReset({tx})),error=>error instanceof ResetAbort&&/Ya existe spec111_carryover/.test(error.message));
  await assert.rejects(savepoint(async()=>{
   await tx.unsafe(`INSERT INTO crm_commercial_journal(id,account_id,action,actor_name) VALUES(${original.journal[0][0]},${filtered.id},'account_updated','Admin')`);
   await runReset({tx,resume:true});
  }),error=>error instanceof ResetAbort&&/no es consistente/.test(error.message)&&/crm_commercial_journal/.test(error.message));
  await assert.rejects(savepoint(async()=>{await tx`DROP TABLE spec111_carryover`;await runReset({tx,resume:true});}),error=>error instanceof ResetAbort&&/--resume pero no existe/.test(error.message));

  console.log('A resumed second run changes nothing');
  const again=await runReset({tx,resume:true,expectBusinesses:11,expectComarca:comarcaId,expectDeleted:{},expectCarried:{}});
  assert.deepEqual(again.remaining,done.remaining);
  assert.equal(again.groups.trash,2,'trash still counted from the carry-over');

  console.log('A run after new flags keeps every flag (newest value per column)');
  await tx`UPDATE crm_accounts SET deleted_at='2026-12-01T10:00:00Z' WHERE id IN (${plain.id},${trashed.id})`;
  const flagged=await runReset({tx,resume:true,expectBusinesses:11,expectComarca:comarcaId,expectDeleted:{},expectCarried:{crm_accounts:2}});
  assert.equal(flagged.groups.trash,3);

  console.log('Migrations 067–073, then a failing 074 rolls back');
  for(const name of spec111.filter(n=>n<'074'))await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  const file074=await readFile('migrations/'+spec111.at(-1),'utf8');
  await assert.rejects(savepoint(async()=>{
   await tx`UPDATE spec111_carryover SET row_data=jsonb_set(row_data,'{destination_id}',to_jsonb(${plain.id}::bigint)) WHERE source='crm_account_merges' AND row_data->>'source_id'=${String(mergedSource.id)}`;
   await tx.unsafe(file074);
  }),error=>/registros de fusión no coinciden/.test(error.message));
  assert.notEqual((await tx`SELECT to_regclass('spec111_carryover') AS r`)[0].r,null,'the carry-over is intact after the failed 074');
  assert.equal(await count('crm_account_merges'),0);

  console.log('074 restores everything');
  await tx.unsafe(file074);
  assert.equal((await tx`SELECT to_regclass('spec111_carryover') AS r`)[0].r,null);
  assert.notEqual((await tx`SELECT to_regclass('spec111_carryover_done') AS r`)[0].r,null,'renamed, dropped later after the smoke');
  const after=new Map((await tx`SELECT id::text,status,verified_at IS NOT NULL AS verified,archived_at IS NOT NULL AS archived,deleted_at,
   merged_into_id::text AS merged,deletion_reason,do_not_contact,referred_to_leandro,is_client FROM crm_accounts`).map(r=>[r.id,r]));
  assert.equal(after.size,11);
  const at=row=>after.get(String(row.id));
  assert.deepEqual(ids(accounts).filter(id=>after.get(id).deleted_at).sort(),ids([plain,trashed,comarcaTrashed]).sort(),'trash stays trash, the new flag too');
  assert.equal(at(trashed).deleted_at.toISOString(),'2026-12-01T10:00:00.000Z','the newest flag value wins');
  assert.equal(at(trashed).deletion_reason,'duplicado');
  assert.equal(at(mergedSource).merged,String(mergeTarget.id),'merged stays merged');
  assert.equal(at(comarcaMerged).merged,comarcaId);
  assert.equal(at(archived).archived,true,'archived stays archived');
  assert.equal(at(client).status,'client');assert.equal(at(client).is_client,true);
  assert.ok(ids(accounts).filter(id=>id!==String(client.id)).every(id=>after.get(id).status==='new'),'everyone else is Nuevo: activity never implies contact');
  assert.deepEqual(ids(accounts).filter(id=>after.get(id).verified).sort(),ids([filtered,managed,client,archived,trashed,mergeTarget,comarca]).sort(),'filtered or reviewed → Verificado');
  assert.equal(at(filtered).do_not_contact,true);assert.equal(at(filtered).referred_to_leandro,true);
  assert.deepEqual(byId(await tx`SELECT to_jsonb(m) AS row FROM crm_account_merges m`),original.merges,'merge records identical (id, source, destination, snapshot)');
  assert.deepEqual((await tx`SELECT id::text,action FROM crm_commercial_journal ORDER BY id`).map(r=>[r.id,r.action]),original.journal,'business history survives with its ids');
  assert.equal((await tx`SELECT metadata->'after'->>'telefono' AS phone FROM crm_commercial_journal WHERE account_id=${comarca.id} AND action='account_updated'`)[0].phone,'3442 000001');
  assert.deepEqual(await tx`SELECT id::text,account_id::text,name,deleted_at IS NOT NULL AS deleted FROM crm_contacts ORDER BY id`,original.people,'people of every business stay, trashed and merged ones included');
  assert.deepEqual(await tx`SELECT id::text,account_id::text,contact_id::text FROM crm_data_evidence ORDER BY id`,original.evidence);
  assert.deepEqual(await tx`SELECT id::text,account_id::text,contact_id::text,channel FROM crm_contact_restrictions ORDER BY id`,original.restrictions,'restrictions stay; one without contact becomes business-wide');
  for(const table of ['crm_tasks','crm_activities','crm_work_journal','crm_communication_journal','crm_auto_registrations'])assert.equal(await count(table),0,`${table} stays empty`);

  console.log('Kept rows are identical to the originals, column by column');
  const nulled={activity_id:null,task_id:null,delegated_task_id:null};
  const messagesAfter=byId(await tx`SELECT to_jsonb(m) AS row FROM crm_messages m`);
  assert.deepEqual(Object.keys(messagesAfter).sort(),[...keptMessages].sort());
  for(const id of keptMessages)assert.deepEqual(messagesAfter[id],{...omit(original.messages[id],['lead_id']),...nulled},`message ${id}`);
  const inboundAfter=byId(await tx`SELECT to_jsonb(i) AS row FROM crm_inbound_messages i`);
  assert.deepEqual(Object.keys(inboundAfter).sort(),[inboundReply,inboundWhatsapp].sort());
  for(const [id,row] of Object.entries(original.inbound))assert.deepEqual(inboundAfter[id],{...omit(row,['lead_id']),response_id:null},`inbound ${id}`);
  const outboxAfter=byId(await tx`SELECT to_jsonb(o) AS row FROM email_outbox o`);
  assert.deepEqual(Object.keys(outboxAfter).sort(),Object.keys(original.outbox).sort());
  for(const [id,row] of Object.entries(original.outbox))assert.deepEqual(outboxAfter[id],omit(row,['lead_id']),`outbox ${id}`);
  assert.deepEqual(byId(await tx`SELECT to_jsonb(e) AS row FROM crm_email_events e`),original.events,'email events of kept emails only');
  const [guard]=await tx`SELECT m.status AS message,o.status AS outbox,o.inbound_message_id::text AS inbound FROM crm_messages m JOIN email_outbox o ON o.id=m.outbox_id WHERE m.id=${unknownMessage}`;
  assert.deepEqual(guard,{message:'unknown',outbox:'unknown',inbound:inboundReply},'the uncertain reply still blocks a second send');

  // Same message branches as businessTimeline() in src/helpers/businessHistoryServer.ts, over the family (La Comarca + merged into it).
  const family=[comarcaId,String(comarcaMerged.id)];
  const timeline=await tx`SELECT * FROM (
   SELECT CASE WHEN i.is_outgoing THEN 'outbound' ELSE 'inbound' END AS kind,i.received_at AS at,left(i.text_body,2000) AS text
   FROM crm_inbound_messages i WHERE i.account_id::text IN ${tx(family)} AND i.status NOT IN ('dismissed','voided','unmatched') AND i.is_automatic=false
   UNION ALL
   SELECT 'outbound',coalesce(m.completed_at,m.created_at),left(coalesce(m.text_body,nullif(m.body,''),m.template_snapshot->>'finalBody',''),2000)
   FROM crm_messages m WHERE m.account_id::text IN ${tx(family)} AND m.status IN ('manual_sent','accepted','delivery_confirmed','replied')) e ORDER BY at DESC`;
  assert.deepEqual(timeline.map(r=>r.text),['¿Qué incluye?','Nos interesa','Hola','Hola Marta, te paso la propuesta','Mensaje del duplicado'],'La Comarca messages read through the timeline');
  assert.ok(await count(`crm_resource_journal WHERE entity='crm_messages' AND entity_id IN ('${whatsapp}','${email}')`)>0,'kept messages keep their audit rows');
  assert.equal(await count(`crm_resource_journal WHERE entity='crm_messages' AND entity_id IN ('${otherMessage}','${draft}','${failed}')`),0);
  assert.equal(await disabledTriggers(),0,'074 enables the triggers again');
  throw rollback;
 });
}catch(error){
 if(error!==rollback)throw error;
 console.log('Spec 111 reset core: OK (rolled back)');
}

// Real CLI on a committed throwaway schema: the dry run must leave nothing behind (ROLLBACK path) and the execute must commit.
const cliSchema='spec111_cli_'+Date.now();
const cli=postgres(process.env.DATABASE_URL,{max:1,prepare:false,onnotice:()=>{},path:socket,connection:{search_path:`${cliSchema},public`}});
try{
 console.log('CLI: dry run rolls back, execute commits, a later plain run refuses the stale carry-over');
 await database.unsafe(`CREATE SCHEMA ${cliSchema}`);
 await cli.begin(async tx=>{for(const name of before067)await tx.unsafe(await readFile('migrations/'+name,'utf8'));});
 await cli`INSERT INTO users(email,display_name,role) VALUES('s@example.com','S','user')`;
 await cli`INSERT INTO crm_accounts(nombre,ciudad) VALUES('La Comarca','Colón'),('Otro','Colón')`;
 await cli`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,body) SELECT gen_random_uuid(),id,id,'whatsapp','+54','s@example.com','manual_sent','hola' FROM crm_accounts`;
 await cli`INSERT INTO crm_commercial_journal(account_id,action,actor_name) SELECT id,'account_updated','S' FROM crm_accounts`;
 await cli`UPDATE crm_accounts SET deleted_at=now() WHERE nombre='Otro'`;
 const snapshot=async()=>(await cli`SELECT (SELECT count(*) FROM crm_messages)::int AS messages,(SELECT count(*) FROM crm_commercial_journal)::int AS journal,
  (SELECT count(*) FROM crm_accounts WHERE deleted_at IS NOT NULL)::int AS trash,to_regclass('spec111_carryover') IS NOT NULL AS carryover`)[0];
 const before=await snapshot();
 const lines=[];const quiet={log:line=>lines.push(line),error:line=>lines.push(String(line))};
 const dry=await runResetCli({sql:cli,args:[],...quiet});
 assert.equal(dry.exitCode,0,lines.join('\n'));
 assert.deepEqual(await snapshot(),before,'the dry run committed nothing');
 assert.ok(lines.some(l=>l.startsWith('Para ejecutar: --execute')));
 const done=await runResetCli({sql:cli,args:dry.command.split(' '),...quiet});
 assert.equal(done.exitCode,0,lines.join('\n'));
 assert.deepEqual(await snapshot(),{messages:0,journal:0,trash:0,carryover:true});
 assert.equal((await runResetCli({sql:cli,args:[],...quiet})).exitCode,1);
 assert.match(lines.at(-1),/Ya existe spec111_carryover/);
 assert.equal((await runResetCli({sql:cli,args:['--resume'],...quiet})).exitCode,0);
 assert.equal((await runResetCli({sql:cli,args:['--execute','--database-name=otra'],...quiet})).exitCode,1);
 console.log('Spec 111 reset CLI: OK');
}finally{
 await database.unsafe(`DROP SCHEMA IF EXISTS ${cliSchema} CASCADE`);
 await cli.end();
 await database.end();
}
