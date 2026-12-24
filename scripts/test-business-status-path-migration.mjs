import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import postgres from 'postgres';

// Migration 090: replays 001–089 in an isolated schema with old data, applies it and checks what each business becomes. Rolls back.
assert.equal(process.env.CRM_TEST_DATABASE,'1','Use a disposable database');
const database=postgres(process.env.DATABASE_URL,{max:1,prepare:false,path:process.env.CRM_TEST_DATABASE_SOCKET});
const rollback=new Error('intentional test rollback');
try{
 await database.begin(async tx=>{
  const schema='status_path_migration_'+Date.now();
  await tx.unsafe(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public`);
  for(const name of (await readdir('migrations')).filter(n=>n.endsWith('.sql')&&n<'090').sort())await tx.unsafe(await readFile('migrations/'+name,'utf8'));
  await tx`INSERT INTO users(email,display_name,role) VALUES('seller@example.com','Vendedora','user')`;
  const account=async(status,extra={})=>(await tx`INSERT INTO crm_accounts ${tx({nombre:'Negocio',ciudad:'Colón',assigned_user_email:'seller@example.com',status,...extra})} RETURNING id`)[0].id;
  const message=async(id,status)=>{const key=randomUUID();await tx`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status) VALUES(${key},${id},${id},'whatsapp','5493442000000','seller@example.com',${status})`;return key;};
  const statusOf=async id=>(await tx`SELECT status FROM crm_accounts WHERE id=${id}`)[0].status;
  const talked=await account('contacted'),untouched=await account('new'),opened=await account('new'),sent=await account('new'),called=await account('new'),interested=await account('interested'),trashed=await account('new',{deleted_at:new Date()}),pending=await account('sold_pending'),decided=await account('client');
  await message(opened,'whatsapp_opened');const send=await message(sent,'manual_sent');await message(interested,'accepted');await message(trashed,'manual_sent');
  await tx`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,how,outcome) VALUES(${called},'call','Llamada · No atendió',now(),'call','no_answer')`;
  await tx`INSERT INTO crm_account_sales(account_id,seller_email,previous_status) VALUES(${pending},'seller@example.com','contacted')`;
  await tx`INSERT INTO crm_account_sales(account_id,seller_email,previous_status,status,decided_at) VALUES(${decided},'seller@example.com','contacted','confirmed',now())`;
  // Answered before replies moved the status by themselves; an automatic reply is not an answer. A merged row is frozen.
  const inbound=(id,automatic)=>tx`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,match_method,from_address,received_at,status,source,is_automatic) VALUES(${randomUUID()},'whatsapp',${randomUUID()},${id},'manual','+5493442000000',now(),'registered','userscript',${automatic})`;
  const answered=await account('new'),autoAnswered=await account('new'),merged=await account('contacted');
  await message(answered,'manual_sent');await inbound(answered,false);await inbound(autoAnswered,true);
  await tx`UPDATE crm_accounts SET merged_into_id=${interested},merged_at=now() WHERE id=${merged}`;
  const rules=value=>JSON.stringify([{name:'Vista',config:{filterGroups:[{rules:[{field:'businessStatus',operator:'eq',value}]}],nested:JSON.stringify({value})}}]);
  await tx`INSERT INTO app_settings(key,value) VALUES('lead_saved_views:7',${rules('contacted')}),('business_list_team_defaults_v1',${rules('contacted')}),('lead_saved_views:8',${rules('interested')}),('other_setting',${rules('contacted')}) ON CONFLICT(key) DO UPDATE SET value=excluded.value`;

  await tx.unsafe(await readFile('migrations/090_business_status_path.sql','utf8'));

  assert.equal(await statusOf(talked),'in_conversation','«ya hablamos» becomes En conversación');
  assert.equal(await statusOf(untouched),'new');assert.equal(await statusOf(opened),'new','an opened chat is not a send');
  assert.equal(await statusOf(sent),'contacted');assert.equal(await statusOf(called),'contacted','an unanswered call is an attempt');
  assert.equal(await statusOf(answered),'in_conversation','an old reply is a conversation');assert.equal(await statusOf(autoAnswered),'new');assert.equal(await statusOf(merged),'contacted','a merged business is not updated');
  assert.equal(await statusOf(interested),'interested');assert.equal(await statusOf(trashed),'new','the trash is not touched');
  assert.deepEqual((await tx`SELECT previous_status FROM crm_account_sales ORDER BY id`).map(r=>r.previous_status).sort(),['contacted','in_conversation'],'only a pending sale is translated');
  assert.equal((await tx`SELECT previous_status FROM crm_account_sales WHERE account_id=${pending}`)[0].previous_status,'in_conversation');
  const settings=Object.fromEntries((await tx`SELECT key,value FROM app_settings`).map(r=>[r.key,r.value]));
  assert.equal(settings['lead_saved_views:7'],rules('in_conversation'));assert.equal(settings['business_list_team_defaults_v1'],rules('in_conversation'));
  assert.equal(settings['lead_saved_views:8'],rules('interested'));assert.equal(settings.other_setting,rules('contacted'),'other settings stay');
  const [entry]=await tx`SELECT metadata FROM crm_commercial_journal WHERE account_id=${sent} ORDER BY id DESC LIMIT 1`;
  assert.deepEqual([entry.metadata.before.status,entry.metadata.after.status,entry.metadata.origin,entry.metadata.cause],['new','contacted','system','migration:090']);
  // The new trigger: undoing the send the migration counted returns to Nuevo; a new send moves it again.
  await tx`UPDATE crm_messages SET status='voided' WHERE id=${send}`;assert.equal(await statusOf(sent),'new');
  await message(sent,'accepted');assert.equal(await statusOf(sent),'contacted');
  throw rollback;
 });
}catch(error){if(error!==rollback)throw error;}finally{await database.end();}
console.log('Business status path migration (090): statuses, pending sales, saved views, journal and send trigger passed');
