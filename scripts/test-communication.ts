import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {call,db,expectStatus,finish,makeAccount,makeUser,randomUUID,stamp,type ApiError,type TestUser} from './spec111TestKit';
import {seedDncTasks,assertDncCancelled,assertDncUntouched} from './lib/dnc-tasks';
import {get,post} from '../src/endpoints/communication';
import {pendingContactFollowUps} from '../src/helpers/communicationService';
import {lastContactByAccountSql} from '../src/helpers/contactEvidence';
import type {Message} from '../src/endpoints/communication.schema';

/**
 * Spec 111 T-213: communication without managements. Removed actions fail validation, `prepare_general` requires a purpose and
 * checks templates against the business classifications, every write keeps permissions, No contactar and restrictions,
 * received messages register responses on the business only (No contactar cancels the business tasks), follow-ups group by
 * business and the last-contact rule ignores opened chats, drafts and dismissed messages.
 */

type Mutation=Record<string,unknown>;
const write=async<T=Message>(user:TestUser,body:Mutation,status=200)=>expectStatus(await call<T&ApiError>(post,{user,body}),status,'POST communication '+String(body.action));
const detail=async(user:TestUser,accountId:string,status=200)=>expectStatus(await call<{messages:Message[];inbound:{id:string}[];responses:{id:string}[]}&ApiError>(get,{user,query:{accountId}}),status,'GET communication');
const general=(accountId:string,over:Mutation={})=>({action:'prepare_general',id:randomUUID(),accountId,contactId:null,channel:'whatsapp',purpose:'first_contact',otherPurpose:null,templateId:null,...over});
const column=async(table:string,name:string)=>Number((await sql<{n:string}>`SELECT count(*)::text n FROM information_schema.columns WHERE table_name=${table} AND column_name=${name}`.execute(db)).rows[0].n);
async function inbound(accountId:string,over:{channel?:string;from?:string;contactId?:string|null}={}){
 const id=randomUUID();
 await sql`INSERT INTO crm_inbound_messages(id,channel,external_id,account_id,contact_id,match_method,from_address,from_name,text_body,received_at,status,source)
  VALUES(${id}::uuid,${over.channel??'whatsapp'},${'comm-'+id},${accountId},${over.contactId??null},'manual',${over.from??'5493442000002'},'Dueño','Hola, ¿cómo es?',now(),'pending_review','userscript')`.execute(db);
 return id;
}
const register=(inboundId:string,over:Mutation={})=>({action:'inbound_register',id:randomUUID(),inboundId,category:'interested',summary:'Quiere los planes',otherDetail:null,...over});

try{
 const admin=await makeUser({role:'admin',tag:'comm-admin'}),seller=await makeUser({role:'user',tag:'comm-seller'}),other=await makeUser({role:'user',tag:'comm-other'});
 assert.equal((await call(get,{user:{...seller,cookie:''},query:{accountId:'1'}})).status,401);
 for(const table of ['crm_messages','crm_inbound_messages','crm_communication_responses','crm_contact_restrictions','crm_communication_journal','crm_sales_material_shares','email_outbox'])assert.equal(await column(table,'lead_id'),0,`${table} has no management column`);

 const fresh=await makeAccount({assignedUserEmail:seller.email,telefono:'5493442000001'});
 const contacted=await makeAccount({assignedUserEmail:seller.email,status:'contacted',telefono:'5493442000003'});
 const client=await makeAccount({assignedUserEmail:seller.email,status:'client',telefono:'5493442000004'});
 const foreign=await makeAccount({assignedUserEmail:other.email,telefono:'5493442000005'});
 await db.insertInto('crmAccountClassifications').values([{accountId:contacted,tipo:'Alojamiento',subtipo:'Hotel',createdBy:seller.email},{accountId:contacted,tipo:'Gastronomía',subtipo:'Restaurante',createdBy:seller.email}]).execute();
 assert.equal((await call(get,{user:seller,query:{}})).status,400,'GET requires the business');
 assert.equal((await call(get,{user:seller,query:{leadId:'1'}})).status,400,'A management id is not a valid query');

 // Removed actions fail validation (400) before any permission or data check.
 for(const action of ['prepare','outcome','response_create','response_correct','interaction_correct'])await write(seller,{action,id:randomUUID(),leadId:'1',accountId:contacted,contactId:null,channel:'whatsapp',templateId:null},400);
 await write(seller,{action:'restrict',contactId:null,channel:'email',reason:'Sin negocio'},400);

 // prepare_general: the purpose is required and follows the business state (any status accepts any purpose; care only for clients; verification was retired on 2026-12-19).
 await write(seller,{...general(fresh),purpose:undefined},400);
 // A retired purpose is rejected with a readable 400, in Nuevo and in any other status.
 await write(seller,general(fresh,{purpose:'verification'}),400);
 // A sales purpose is accepted in Nuevo (this default draft is first_contact on a Nuevo business).
 const draft=await write(seller,general(fresh));assert.equal(draft.status,'draft');assert(!('leadId' in draft),'Drafts carry no management');
 assert.equal((await write(seller,{...general(fresh),id:draft.id})).id,draft.id,'A replay returns the same draft');
 await write(seller,general(contacted,{purpose:'verification'}),400);
 await write(seller,general(contacted,{purpose:'care'}),403);
 await write(seller,general(client,{purpose:'care'}));
 await write(seller,general(contacted,{purpose:'other',otherPurpose:''}),400);
 // Template compatibility uses the business classifications.
 const lodging=await db.insertInto('messageTemplates').values({name:'Alojamiento '+stamp,channel:'whatsapp',purpose:'first_contact',vertical:'Alojamiento',body:'<p>Hola {{name}}</p>'}).returningAll().executeTakeFirstOrThrow();
 const shops=await db.insertInto('messageTemplates').values({name:'Comercios '+stamp,channel:'whatsapp',purpose:'first_contact',vertical:'Comercios',body:'<p>Hola</p>'}).returningAll().executeTakeFirstOrThrow();
 const rendered=await write(seller,general(contacted,{purpose:'first_contact',templateId:String(lodging.id)}));assert.match(rendered.body,/Hola Negocio/,'The model renders with the business');
 await write(seller,general(contacted,{purpose:'first_contact',templateId:String(shops.id)}),400);
 // Permissions, No contactar, archive and restrictions on every prepare.
 await write(seller,general(foreign),403);
 const dncBusiness=await makeAccount({assignedUserEmail:seller.email,doNotContact:true});await write(seller,general(dncBusiness),403);
 const archived=await makeAccount({assignedUserEmail:seller.email,archived:true});await write(seller,general(archived),403);
 await write(seller,{action:'restrict',accountId:foreign,contactId:null,channel:'whatsapp',reason:'Ajeno'},403);
 await write(seller,{action:'restrict',accountId:contacted,contactId:null,channel:'whatsapp',reason:'Pidió no recibir WhatsApp'});
 const restriction=(await sql<{id:string}>`SELECT id::text AS id FROM crm_contact_restrictions WHERE account_id=${contacted} AND lifted_at IS NULL`.execute(db)).rows[0];
 await write(seller,general(contacted,{purpose:'first_contact'}),403);
 await write(seller,{action:'lift',id:restriction.id,reason:'Volvió a pedir contacto'},403);
 await write(admin,{action:'lift',id:restriction.id,reason:'Volvió a pedir contacto'});
 await write(seller,general(contacted,{purpose:'first_contact'}));

 // Draft lifecycle: edit, cancel with its revision, WhatsApp dispatch opens the chat (not a contact yet).
 const edited=await write(seller,{action:'edit',id:draft.id,revision:draft.revision,subject:'',body:'Hola, ¿los datos están bien?'});
 await write(seller,{action:'edit',id:draft.id,revision:draft.revision,subject:'',body:'Revisión vieja'},409);
 await write(other,{action:'edit',id:draft.id,revision:edited.revision,subject:'',body:'Ajeno'},403);
 const opened=await write<{message:Message}|Message>(seller,{action:'dispatch',id:draft.id,revision:edited.revision,confirm:true});
 const openedStatus=(await sql<{status:string}>`SELECT status FROM crm_messages WHERE id=${draft.id}::uuid`.execute(db)).rows[0].status;assert.equal(openedStatus,'whatsapp_opened',JSON.stringify(opened).slice(0,200));
 // B-2: the business landline used as WhatsApp fallback opens as stored (no mobile 9); the business WhatsApp gets the 9.
 const wa=async(phones:{telefono?:string;whatsapp?:string})=>{const id=await makeAccount({assignedUserEmail:seller.email,telefono:phones.telefono});if(phones.whatsapp)await db.updateTable('crmAccounts').set({whatsapp:phones.whatsapp}).where('id','=',id).execute();
  const d=await write<Message>(seller,general(id));const e=await write<Message>(seller,{action:'edit',id:d.id,revision:d.revision,subject:'',body:'Hola'});
  return JSON.stringify(await write(seller,{action:'dispatch',id:d.id,revision:e.revision,confirm:true}));};
 assert.match(await wa({telefono:'03447 421180'}),/wa\.me\/543447421180\?/,'landline: no 9');
 assert.match(await wa({telefono:'03447 421180',whatsapp:'3447 600700'}),/wa\.me\/5493447600700\?/,'business WhatsApp: 9 added');
 const toCancel=await write(seller,general(contacted,{purpose:'resume'}));
 await write(seller,{action:'cancel_draft',id:toCancel.id,revision:toCancel.revision+1},409);await write(seller,{action:'cancel_draft',id:toCancel.id,revision:toCancel.revision});
 assert(!(await detail(seller,contacted)).messages.some(m=>m.id===toCancel.id&&m.status==='draft'),'A cancelled draft leaves the list');
 // Manual contact: a call recorded as done, then a pending attempt on another channel completed.
 const call1=await write(seller,{action:'manual_start',id:randomUUID(),accountId:contacted,contactId:null,channel:'call',purpose:'resume',otherPurpose:null,recipient:'5493442000003',recipientName:'Dueño',destination:null,body:'Hablamos de los planes',result:'manual_sent',templateId:null});
 assert.equal(call1.status,'manual_sent');
 const pendingCall=await write(seller,{action:'manual_start',id:randomUUID(),accountId:contacted,contactId:null,channel:'other',purpose:'resume',otherPurpose:null,recipient:'Formulario web',recipientName:'Dueño',destination:'Formulario de contacto del sitio',body:'Llamada de seguimiento',result:null,templateId:null});
 assert.equal(pendingCall.status,'manual_pending');
 assert.equal((await write(seller,{action:'manual_complete',id:pendingCall.id,result:'manual_no_contact',summary:'No atendió'})).status,'manual_no_contact');
 // Owner decision 2026-12-19: every purpose (but verification) is available whatever the status, Nuevo included.
 assert.equal((await write(seller,{action:'manual_start',id:randomUUID(),accountId:fresh,contactId:null,channel:'call',purpose:'resume',otherPurpose:null,recipient:'x',recipientName:'x',destination:null,body:'Llamada de seguimiento',result:'manual_sent',templateId:null})).status,'manual_sent');

 // Received messages: register on the business only; replays, conflicts and links to another business.
 const reply=await inbound(contacted);
 const registration=register(reply);
 const response=await write<{id:string}>(seller,registration);
 assert.equal((await write<{id:string}>(seller,registration)).id,response.id,'A replay returns the same response');
 assert.equal((await write<{id:string;duplicate?:boolean}>(seller,{...registration,id:randomUUID(),category:'information'})).id,response.id,'A registered message keeps its first response');
 assert.equal((await sql<{status:string;responseId:string}>`SELECT status,response_id AS "responseId" FROM crm_inbound_messages WHERE id=${reply}::uuid`.execute(db)).rows[0].status,'registered');
 const foreignSend=randomUUID();await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,last_interaction_at) VALUES(${foreignSend}::uuid,${foreign},${foreign},'whatsapp','5493442000005',${other.email},'manual_sent',now())`.execute(db);
 await write(seller,register(await inbound(contacted),{linkedMessageId:foreignSend}),400);
 const ownSend=randomUUID();await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,last_interaction_at) VALUES(${ownSend}::uuid,${contacted},${contacted},'whatsapp','5493442000003',${seller.email},'manual_sent',now())`.execute(db);
 await write(seller,register(await inbound(contacted),{linkedMessageId:ownSend,newReply:true}),400);
 await write(seller,register(await inbound(contacted),{linkedMessageId:ownSend}));
 // Dismiss with a reason.
 const spam=await inbound(contacted);await write(seller,{action:'inbound_dismiss',id:randomUUID(),inboundId:spam,reason:'no'},400);await write(seller,{action:'inbound_dismiss',id:randomUUID(),inboundId:spam,reason:'Publicidad'});

 // «No contactar» from a response: only the responsible (or an admin); it blocks the business and cancels its pending tasks.
 const blocked=await makeAccount({assignedUserEmail:seller.email,status:'contacted'}),spare=await makeAccount({assignedUserEmail:seller.email});
 const tasks=await seedDncTasks({accountId:blocked,email:seller.email,otherAccountId:spare});
 const dncInbound=await inbound(blocked);
 await write(other,register(dncInbound,{category:'do_not_contact',summary:'No quiere',confirmDoNotContact:true}),403);
 await assertDncUntouched(tasks,'a colleague cannot block');
 await write(seller,register(dncInbound,{category:'do_not_contact',summary:'No quiere'}),409);
 await write(seller,register(dncInbound,{category:'do_not_contact',summary:'No quiere',confirmDoNotContact:true}));
 assert.equal((await db.selectFrom('crmAccounts').select('doNotContact').where('id','=',blocked).executeTakeFirstOrThrow()).doNotContact,true);
 await assertDncCancelled(tasks,seller.email,'response do_not_contact');
 assert.equal(Number((await sql<{n:string}>`SELECT count(*)::text n FROM crm_communication_journal WHERE account_id=${blocked} AND action='do_not_contact_activated'`.execute(db)).rows[0].n),1);
 await write(seller,general(blocked,{purpose:'resume'}),403);

 // Follow-ups («Anotá cómo salió») group by business; a later recorded result covers the earlier sends.
 // Migration 067 deletes the old cutoff setting; follow-ups must still work without it (regression: they were always empty).
 assert.equal((await sql`SELECT 1 FROM app_settings WHERE key='crm_contact_outcome_since'`.execute(db)).rows.length,0);
 {
  const followed=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
  for(const minutes of [30,20])await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,last_interaction_at) VALUES(${randomUUID()}::uuid,${followed},${followed},'whatsapp','5493442000009',${seller.email},'manual_sent',now()-make_interval(mins=>${minutes}))`.execute(db);
  const before=await pendingContactFollowUps(db,{ownerEmail:seller.email,isAdmin:false,accountId:followed});
  assert.deepEqual([before.outcomes.count,before.outcomes.groupCount],[2,1],'Two sends of one business are one group');
  assert(before.outcomes.items.every(i=>!('leadId' in i)),'Follow-ups carry no management');
  await sql`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,how,outcome) VALUES(${followed},'followup','Llamada',now(),'call','talked')`.execute(db);
  assert.equal((await pendingContactFollowUps(db,{ownerEmail:seller.email,isAdmin:false,accountId:followed})).outcomes.count,0,'A later result covers the business sends');
 }

 // Last contact (spec §131): activities with a channel, sent messages and listed inbound; never drafts, opened chats or dismissed messages.
 const evidence=await makeAccount({assignedUserEmail:seller.email,status:'contacted'});
 const lastOf=async()=>(await sql<{at:Date|null}>`SELECT lc.occurred_at AS at FROM crm_accounts a LEFT JOIN ${lastContactByAccountSql()} lc ON lc.account_id=a.id WHERE a.id=${evidence}`.execute(db)).rows[0].at;
 for(const status of ['draft','whatsapp_opened','manual_not_done'])await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,last_interaction_at) VALUES(${randomUUID()}::uuid,${evidence},${evidence},'whatsapp','x',${seller.email},${status},now())`.execute(db);
 const dismissedId=await inbound(evidence);await sql`UPDATE crm_inbound_messages SET status='dismissed' WHERE id=${dismissedId}::uuid`.execute(db);
 await sql`INSERT INTO crm_activities(account_id,type_id,title,occurred_at,how,outcome) VALUES(${evidence},'followup','Nota sin canal',now(),NULL,NULL)`.execute(db);
 assert.equal(await lastOf(),null,'Drafts, opened chats, not sent attempts, dismissed messages and activities without a channel are no contact');
 await sql`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,owner_email,status,last_interaction_at,completed_at) VALUES(${randomUUID()}::uuid,${evidence},${evidence},'whatsapp','x',${seller.email},'manual_sent',now()-interval '2 days',now()-interval '2 days')`.execute(db);
 const sent=await lastOf();assert(sent&&Date.now()-sent.getTime()>86400000,'A sent message counts');
 await inbound(evidence);assert(Date.now()-(await lastOf())!.getTime()<60000,'A received message counts');

 // Spec 111 T-214: adding an internal or «Para tus redes» material to a draft answers 400 with code MATERIAL_NOT_SENDABLE.
 const materialDraft=await write(seller,general(contacted,{purpose:'relationship'}));
 for(const kind of ['internal','social']){
  const materialId=randomUUID();
  await sql`INSERT INTO crm_sales_materials(id,title,kind,source,created_by_email) VALUES(${materialId}::uuid,${'No enviable '+kind+' '+stamp},${kind},'url','admin@example.com')`.execute(db);
  await sql`INSERT INTO crm_sales_material_versions(id,material_id,version,url,actor_email) VALUES(${randomUUID()}::uuid,${materialId}::uuid,1,'https://example.com/x','admin@example.com')`.execute(db);
  await sql`UPDATE crm_sales_materials SET current_version=1 WHERE id=${materialId}::uuid`.execute(db);
  const refused=await call<ApiError>(post,{user:seller,body:{action:'material_add',id:materialDraft.id,revision:materialDraft.revision,materialId,attach:false}});
  assert.equal(refused.status,400,kind+': '+JSON.stringify(refused.data));assert.equal(refused.data.code,'MATERIAL_NOT_SENDABLE');
 }

 // GET: business detail without management fields.
 const view=await detail(seller,contacted);
 assert(view.messages.length>0&&view.messages.every(m=>!('leadId' in m)&&!('delegatedTaskId' in m)),'Messages carry no management or delegation');
 assert(!('openManagements' in view),'No open managements in the detail');
 console.log('Communication (spec 111): removed actions, prepare_general purposes and templates, permissions, restrictions, drafts, manual contacts, business responses with No contactar, follow-ups and last contact passed');
}finally{await finish();}
