import {assertActiveAssignee} from './activeAssignee';
import {cancelRecontactTaskFor} from './recontactTask';
import {CONTACT_EVIDENCE_STATUSES} from './contactEvidence';
import {terminalEmailEvent} from './emailEngagement';
import {templateCompatibility} from './messageTemplatePolicy';
import {assertAccountReadable,assertAccountWritable,assertCanRecordDoNotContact,lockAccounts} from './crmPermissions';
import {DO_NOT_CONTACT_READ_ONLY,RESTRICTION_RECORD_DENIED} from './doNotContactPermission';
import {createHash,randomUUID} from 'node:crypto';
import {sql,type Kysely,type RawBuilder,type Selectable,type Transaction} from 'kysely';
import {z} from 'zod';
import type {DB} from './schema';
import type {User} from './User';
import type {Message,CommunicationMutation} from '../endpoints/communication.schema';
import {normalizeField} from './dataNormalization';
import {renderMessageTemplate,renderMessageTemplateHtml,htmlToPlainText,unresolvedTemplateVariables} from './renderMessageTemplate';
import {htmlToWhatsApp} from './templateChannelFormatting';
import {buildHospedaEmailHtml,buildHospedaEmailText} from './hospedaEmailLayout';
import {setWorkActor} from './workAudit';
import { withDefaultMessageVariables } from './messageVariables';
import {buildMessageTemplateContext} from './messageTemplateContext';
import {resolveTemplateMaterials} from './templateMaterialService';
import {UNRESOLVED_MATERIAL_MESSAGE,hasMaterialReferences} from './templateMaterials';
import {voidAutoRegistration} from './autoRegistration';
import {OUTCOME_READY_STATUSES,OUTCOME_STALE_DAYS,UNCONFIRMED_FOLLOW_UP_STATUSES,UNCONFIRMED_STALE_HOURS,WHATSAPP_SCRIPT_WAIT_MS,FOLLOW_UP_GROUP_ITEM_LIMIT} from './contactOutcome';
import {INSTAGRAM_DESTINATION,INSTAGRAM_ECHO_WAIT_MS,attemptUsername,instagramChatUrl,isInstagramAttempt,normalizeInstagramUsername} from './instagramChat';
import {instagramComposerFlags,resolveEarlierInstagramEcho,withEchoSavepoint} from './instagramEcho';
import {instagramAccountUsername,instagramThreadFor} from './instagramThreads';
import {sendInboundReply} from './emailReply';
import {claimDraftMaterials,markAttachedVersions,mutateDraftMaterial,revokeDraftShares,withMaterials} from './salesMaterialDraft';import {redactPresignedUrls} from './salesMaterialMessage';
import {whatsappAttachEligibility,whatsappAttachSingleEligible} from './salesMaterialMessage';
export type Executor=Kysely<DB>|Transaction<DB>;
export const USERSCRIPT_CONFIRMED_RESULT='Envío confirmado por el script de WhatsApp';
/** Columns read back to recognise a replayed inbound registration (camelCased by the Kysely plugin). */
type ResponseReplay={id:string;actorEmail:string;accountId:string|number;category:string;contactId:string|number|null;linkedMessageId:string|null};
export class CommunicationForbidden extends Error{}
export class CommunicationConflict extends Error{}
export const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const json=(v:unknown)=>JSON.stringify(v);
async function templateOwnerName(e:Executor,email:string|null|undefined,user:User){
 if(!email)return user.fullName?.trim()||user.displayName;
 const owner=await e.selectFrom('users').select(['displayName','fullName']).where('email','=',email).executeTakeFirst();
 return owner?.fullName?.trim()||owner?.displayName||user.displayName;
}
async function messageVariables(e:Executor){
 const row=await e.selectFrom('appSettings').select('value').where('key','=','crm_message_variables').executeTakeFirst();
 return withDefaultMessageVariables(row?.value?JSON.parse(row.value):null);
}
/** Account ids whose rows act as the communication mutex for one transaction. */
export type CommunicationLockScope={accountIds:readonly unknown[]};
/**
 * Serializes communication writers per business instead of globally.
 * ROW EXCLUSIVE (what any INSERT/UPDATE takes) never blocks ordinary writers, but it conflicts with the
 * SHARE ROW EXCLUSIVE table lock that merges and imports take on crm_accounts first, so no merge can run or
 * move rows between accounts while this transaction is open. The scope is resolved after that lock, so the
 * account ids are stable; then the affected crm_accounts rows are locked FOR UPDATE. Every writer of an
 * account row (status, do_not_contact, archive, trash, reassignment) and every INSERT referencing it (FOR KEY SHARE)
 * waits for this transaction. Spec 111: there are no managements, so `leads` is no longer part of the lock.
 */
export async function lockCommunication(e:Executor,scope:(e:Executor)=>Promise<CommunicationLockScope>){await sql`LOCK TABLE crm_accounts,crm_contact_restrictions,crm_messages IN ROW EXCLUSIVE MODE`.execute(e);await lockAccounts(e,(await scope(e)).accountIds);}
const accountsOf=async(e:Executor,query:RawBuilder<{accountId:string}>)=>({accountIds:(await query.execute(e)).rows.map(r=>r.accountId)});
const messageScope=(id:string)=>(e:Executor)=>accountsOf(e,sql<{accountId:string}>`SELECT account_id FROM crm_messages WHERE id=${id}::uuid`);
/** Resolves the business(es) a communication mutation reads or writes; unknown ids resolve to no rows and fail later with the usual error. */
function communicationScope(input:Exclude<CommunicationMutation,{action:'dispatch'}>){return async(e:Executor):Promise<CommunicationLockScope>=>{
 if(input.action==='prepare_general'||input.action==='manual_start')return {accountIds:[input.accountId]};
 if(input.action==='inbound_register'||input.action==='inbound_dismiss'||input.action==='inbound_reply')return accountsOf(e,sql<{accountId:string}>`SELECT account_id FROM crm_inbound_messages WHERE id=${input.inboundId}::uuid AND account_id IS NOT NULL`);
 if(input.action==='email_resolve_uncertain')return messageScope(input.messageId)(e);
 if(input.action==='restrict')return {accountIds:[input.accountId]};
 if(input.action==='lift')return accountsOf(e,sql<{accountId:string}>`SELECT account_id FROM crm_contact_restrictions WHERE id=${input.id}`);
 if(input.action==='material_retry_without_attachments')return messageScope(input.messageId)(e);
 return messageScope(input.id)(e);
};}
export async function communicationConfig(e:Executor){const r=await e.selectFrom('appSettings').select('value').where('key','=','crm_communication').executeTakeFirstOrThrow();return z.object({recentContactHours:z.number().int().min(1).max(720),maxDocumentBytes:z.number().int().min(1).max(2097152)}).parse(JSON.parse(r.value));}
/**
 * Loads the (not merged) business of a communication and checks the caller: read access always, write access with `write`. A trashed
 * business refuses every communication action. Spec 111: there is no management context any more.
 */
export async function communicationContext(e:Executor,accountId:string,user:User,write:boolean){
 const account=await e.selectFrom('crmAccounts').selectAll().where('id','=',accountId).where('mergedIntoId','is',null).executeTakeFirstOrThrow();assertAccountReadable(user,account);
 if(account.deletedAt)throw new CommunicationForbidden('El negocio está en la papelera.');
 if(write)assertAccountWritable(user,account);
 return {account};
}
async function accountClassifications(e:Executor,accountId:string){const order=(await e.selectFrom('crmVerticals').select('name').orderBy('sortOrder').orderBy('name').execute()).map(row=>row.name),rank=new Map(order.map((name,index)=>[name,index]));const rows=await e.selectFrom('crmAccountClassifications').select(['tipo','subtipo']).where('accountId','=',accountId).execute();return rows.sort((a,b)=>(rank.get(a.tipo)??Number.MAX_SAFE_INTEGER)-(rank.get(b.tipo)??Number.MAX_SAFE_INTEGER)||a.tipo.localeCompare(b.tipo)||(a.subtipo??'').localeCompare(b.subtipo??''));}
async function accountVerticals(e:Executor,accountId:string){return [...new Set((await accountClassifications(e,accountId)).map(row=>row.tipo))];}
export async function communicationJournal(e:Executor,v:{accountId:string;entityType:string;entityId:string;action:string;actor:User|null;automatic?:boolean;triggeredBy?:string|null;before?:unknown;after?:unknown;relatedEventId?:string|null}){
 const row=await sql<{id:string}>`INSERT INTO crm_communication_journal(account_id,original_account_id,entity_type,entity_id,action,actor_email,actor_name,is_automatic,triggered_by_email,related_event_id,before_value,after_value) VALUES(${v.accountId},${v.accountId},${v.entityType},${v.entityId},${v.action},${v.actor?.email??null},${v.actor?.displayName??null},${v.automatic??false},${v.triggeredBy??null},${v.relatedEventId??null},${v.before===undefined?null:json(v.before)}::text::jsonb,${v.after===undefined?null:json(v.after)}::text::jsonb) RETURNING id`.execute(e);
 return row.rows[0].id;
}
async function withAutomaticStateChange<T>(e:Executor,cause:string,action:()=>Promise<T>):Promise<T>{
 const previous=(await sql<{origin:string|null;cause:string|null}>`SELECT current_setting('crm.state_change_origin',true) AS origin,current_setting('crm.state_change_cause',true) AS cause`.execute(e)).rows[0];
 await sql`SELECT set_config('crm.state_change_origin','automatic',true),set_config('crm.state_change_cause',${cause},true)`.execute(e);
 try{return await action();}finally{await sql`SELECT set_config('crm.state_change_origin',${previous?.origin??''},true),set_config('crm.state_change_cause',${previous?.cause??''},true)`.execute(e);}
}
/**
 * Kept for the callers of a confirmed send. Spec 111: a «care» send no longer marks the business as client; only an admin confirming
 * a sale moves it to Cliente (`crm_accounts.status`, D5), and the status trigger refuses any direct `is_client` change.
 */
export async function markClientForCare(_e:Executor,_m:Message,_user:Pick<User,'role'|'email'>):Promise<void>{}
/** Refuses an outgoing contact on a trashed, No contactar or archived business, or through a channel with an active restriction. */
export async function assertAccountContactAllowed(e:Executor,accountId:string,contactId:string|null,channel:string){
 const account=await e.selectFrom('crmAccounts').selectAll().where('id','=',accountId).where('mergedIntoId','is',null).executeTakeFirstOrThrow();
 if(account.deletedAt)throw new CommunicationForbidden('El negocio está en la papelera.');if(account.doNotContact)throw new CommunicationForbidden('El negocio tiene una restricción de no contactar.');if(account.archivedAt)throw new CommunicationForbidden('El negocio está archivado.');
 const restriction=await activeRestriction(e,{accountId,contactId,channel});
 if(restriction)throw new CommunicationForbidden('No contactar: '+restriction.reason);
}
/** The active restriction that blocks `channel` for the person, or a business-wide one (no person), if any. */
async function activeRestriction(e:Executor,{accountId,contactId,channel}:{accountId:string;contactId:string|null;channel:string}){
 return (await sql<{reason:string}>`SELECT reason FROM crm_contact_restrictions WHERE account_id=${accountId} AND lifted_at IS NULL AND channel IN (${channel},'all') AND (contact_id IS NULL OR (contact_id=${contactId}::bigint AND ${contactId}::bigint IS NOT NULL)) LIMIT 1`.execute(e)).rows[0];
}
/** Conflict text when the business has no Instagram username the composer (and the webhook) can use. */
export const INSTAGRAM_USERNAME_MISSING='El negocio no tiene un usuario de Instagram válido.';
/** `@usuario` of the business, the only Instagram destination (spec 92: persons have no Instagram field). */
export function instagramRecipient(account:{perfilInstagram?:string|null}):string|null{const username=normalizeInstagramUsername(account.perfilInstagram);return username?'@'+username:null;}
/** What a manual «Red social» record typed as «instagram» stores instead, so it is never taken for a composer attempt. */
export const MANUAL_INSTAGRAM_DESTINATION='Instagram (manual)';
async function channelTarget(e:Executor,account:Selectable<DB['crmAccounts']>,contactId:string|null,channel:'email'|'whatsapp'|'instagram'){
 if(channel==='instagram'){
  // Business-level only: a chosen person is kept as context, the destination is still the business username.
  const value=instagramRecipient(account);if(!value)throw new CommunicationConflict(INSTAGRAM_USERNAME_MISSING);
  if(contactId){const contact=await e.selectFrom('crmContacts').select('id').where('id','=',contactId).where('accountId','=',account.id).where('deletedAt','is',null).executeTakeFirst();if(!contact)throw new Error('La persona no pertenece a este negocio.');}
  return {contactId,name:account.nombre,value};
 }
 const contacts=await e.selectFrom('crmContacts').selectAll().where('accountId','=',account.id).where('deletedAt','is',null).execute();
 const field=channel==='email'?'email':'phone';
 if(contactId){const contact=contacts.find(c=>String(c.id)===contactId);if(!contact)throw new Error('La persona no pertenece a este negocio.');const value=String(contact[field]??'').trim();if(!value)throw new Error('La persona no tiene un destino para este canal.');return {contactId:String(contact.id),name:contact.name,value};}
 if(contacts.some(c=>String(c[field]??'').trim()))throw new CommunicationConflict('Elegí la persona de contacto para este canal.');
 const value=String(channel==='email'?account.email:(account.whatsapp||account.telefono)??'').trim();if(!value)throw new Error('No hay un dato general para este canal.');return {contactId:null,name:account.nombre,value};
}
export async function messageFor(e:Executor,id:string,user:User,lock=false){const r=await sql<Message>`SELECT * FROM crm_messages WHERE id=${id}::uuid ${lock?sql`FOR UPDATE`:sql``}`.execute(e);const m=r.rows[0];if(!m)throw new Error('Mensaje inexistente');if(user.role!=='admin'&&m.ownerEmail!==user.email)throw new CommunicationForbidden('Interacción de otro usuario.');await communicationContext(e,String(m.accountId),user,false);return m;}
/** Cancels a draft after checking ownership, its business and its revision; journaled like an explicit cancellation. */
async function cancelDraft(e:Executor,draft:{id:string;revision:number},user:User,accountId?:string){
 const m=await messageFor(e,draft.id,user,true);if(accountId&&String(m.accountId)!==accountId)throw new Error('El borrador no pertenece a este negocio.');
 if(m.status!=='draft'||m.revision!==draft.revision)throw new CommunicationConflict('El borrador cambió o ya fue utilizado.');
 const cancelled=(await sql<Message>`UPDATE crm_messages SET status='cancelled',revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid RETURNING *`.execute(e)).rows[0];
 await revokeDraftShares(e,{message:m,user});
 await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'draft_cancelled',actor:user,before:{status:m.status},after:{status:'cancelled'}});return cancelled;
}
/** Stored body of a fresh draft: WhatsApp markup, plain text for Instagram (it shows `*asterisks*` literally) or the email HTML. */
const channelBody=(channel:'email'|'whatsapp'|'social',rendered:string)=>channel==='whatsapp'?htmlToWhatsApp(rendered).normalize('NFC'):channel==='social'?htmlToPlainText(rendered).normalize('NFC'):rendered;
/** Spec 111 purpose rules of an outgoing contact: Nuevo only verifies, «Otro» needs its detail and «Atención» is only for clients. */
function assertContactPurpose(account:Selectable<DB['crmAccounts']>,purpose:string,otherPurpose:string|null){
 if(account.status==='new'&&purpose!=='verification')throw new CommunicationForbidden('En estado Nuevo solo se permite verificar los datos.');
 if(account.status!=='new'&&purpose==='verification')throw new CommunicationForbidden('La verificación solo está disponible en estado Nuevo.');
 if(purpose==='other'&&!otherPurpose?.trim())throw new Error('Aclaración obligatoria para Otro propósito.');
 // Spec 111 (D5): only an admin confirming a sale makes a business Cliente, so «care» never converts it any more.
 if(purpose==='care'&&account.status!=='client')throw new CommunicationForbidden('La atención solo está disponible para negocios que ya son clientes.');
}
/** Verticals and subtypes of the business, for template compatibility and variables (spec 111: business classifications only). */
async function businessScope(e:Executor,accountId:string){const classes=await accountClassifications(e,accountId);return {verticals:[...new Set(classes.map(row=>row.tipo))],subtypes:[...new Set(classes.map(row=>row.subtipo).filter((value):value is string=>!!value))]};}
/** Template variables of a contact of `account`, with the previous variant picks of the template on this business. */
async function templateContext(e:Executor,{account,template,user,contactId,contactName,phone,email,channel,purpose,variation,scope}:{account:Selectable<DB['crmAccounts']>;template:Selectable<DB['messageTemplates']>;user:User;contactId:string|null;contactName:string|null|undefined;phone:string|null|undefined;email:string|null|undefined;channel:string;purpose:Extract<CommunicationMutation,{action:'prepare_general'}>['purpose'];variation:number|undefined;scope:{verticals:string[];subtypes:string[]}}){
 const ownerName=await templateOwnerName(e,account.assignedUserEmail,user);const shortName=await e.selectFrom('users').select('displayName').where('email','=',account.assignedUserEmail??user.email).executeTakeFirst();
 const previous=(await sql<{picks:Record<string,string>|null}>`SELECT template_snapshot->'variantPicks' AS picks FROM crm_messages WHERE account_id=${account.id} AND template_snapshot->>'id'=${String(template.id)} AND template_snapshot ? 'variantPicks' ORDER BY created_at DESC LIMIT 1`.execute(e)).rows[0]?.picks??{};
 return buildMessageTemplateContext({accountId:account.id,contactId,name:account.nombre,contact:contactName,city:account.ciudad,verticals:scope.verticals,subtypes:scope.subtypes,phone,email,website:account.sitioWeb,sender:ownerName,senderShort:shortName?.displayName??user.displayName,senderEmail:account.assignedUserEmail??user.email,isClient:account.status==='client',channel,purpose,variation,previousPicks:previous});
}
async function prepareGeneral(e:Executor,input:Extract<CommunicationMutation,{action:'prepare_general'}>,user:User){
 const existing=(await sql<Message>`SELECT * FROM crm_messages WHERE id=${input.id}::uuid`.execute(e)).rows[0];if(existing){await messageFor(e,input.id,user);return existing;}
 const {account}=await communicationContext(e,input.accountId,user,true);
 assertContactPurpose(account,input.purpose,input.otherPurpose);
 const instagram=input.channel==='instagram',channel=input.channel==='instagram'?'social' as const:input.channel;
 await assertAccountContactAllowed(e,input.accountId,input.contactId,channel);
 const target=await channelTarget(e,account,input.contactId,input.channel);
 const t=input.templateId?await e.selectFrom('messageTemplates').selectAll().where('id','=',input.templateId).where('active','=',true).executeTakeFirstOrThrow():null;
 const scope=await businessScope(e,String(account.id));
 const incompatible=t?templateCompatibility(t,{channel,verticals:scope.verticals,purpose:input.purpose}):null;if(incompatible)throw new Error(incompatible);
 if(input.discardDraft)await cancelDraft(e,input.discardDraft,user,String(account.id));
 const reusable=(await sql<Message>`SELECT * FROM crm_messages WHERE account_id=${account.id} AND contact_id IS NOT DISTINCT FROM ${target.contactId}::bigint AND channel=${channel} AND recipient=${target.value} AND owner_email=${user.email} AND status='draft' AND purpose IS NOT DISTINCT FROM ${input.purpose} AND other_purpose IS NOT DISTINCT FROM ${input.otherPurpose??null} AND (template_snapshot->>'id') IS NOT DISTINCT FROM ${input.templateId}::text AND coalesce((template_snapshot->>'variation')::int,0)=${input.variation??0} ORDER BY updated_at DESC LIMIT 1 FOR UPDATE`.execute(e)).rows[0];if(reusable)return {...reusable,reusedDraft:true};
 const ctx=t?await templateContext(e,{account,template:t,user,contactId:target.contactId,contactName:target.name,phone:target.value,email:target.value,channel,purpose:input.purpose,variation:input.variation,scope}):null;
 const variableDefinitions=await messageVariables(e);
 const rendered=t&&ctx?renderMessageTemplateHtml(t.body,ctx,variableDefinitions):'<p></p>';const body=channelBody(channel,rendered);const subject=t&&ctx?renderMessageTemplate(t.subject??'',ctx,variableDefinitions):'';const snapshot=t&&ctx?{...t,version:digest({body:t.body,subject:t.subject,updatedAt:t.updatedAt}),context:ctx,variables:variableDefinitions,variantPicks:ctx.__chosenPicks,variation:input.variation??0}:null;
 const created=(await sql<Message>`INSERT INTO crm_messages(id,account_id,original_account_id,contact_id,channel,destination_detail,recipient,recipient_name,subject,body,template_snapshot,owner_email,purpose,other_purpose) VALUES(${input.id}::uuid,${account.id},${account.id},${target.contactId},${channel},${instagram?INSTAGRAM_DESTINATION:null},${target.value},${target.name},${subject},${body},${json(snapshot)}::text::jsonb,${user.email},${input.purpose},${input.otherPurpose}) RETURNING *`.execute(e)).rows[0];
 await communicationJournal(e,{accountId:String(account.id),entityType:'interaction',entityId:created.id,action:'draft_prepared',actor:user,after:{channel:input.channel,purpose:input.purpose,recipient:target.value}});return {...created,freshDraft:true as const};
}
/** What an inbound registration saves as a response of the business (spec 111: no management, no task resolution, no reminder). */
type InboundResponse={id:string;accountId:string;contactId:string|null;channel:'email'|'whatsapp'|'social';recipient:string;recipientName:string;destination:string;linkedMessageId:string|null;category:Extract<CommunicationMutation,{action:'inbound_register'}>['category'];summary:string;exactText:string;otherDetail:string|null;confirmDoNotContact?:boolean};
/**
 * Records the response an inbound message carries, on the business only. A replay of the same user, business, category, person and
 * linked send returns the first row; anything else is a conflict that reveals nothing. «Pidió no ser contactado» needs the standing to
 * record No contactar and an explicit confirmation, and then blocks the business and cancels its pending tasks (D3).
 */
async function registerInboundResponse(e:Executor,input:InboundResponse,user:User){
 const {account}=await communicationContext(e,input.accountId,user,false);
 const replay=(await sql<ResponseReplay>`SELECT id,actor_email,account_id,category,contact_id,linked_message_id FROM crm_communication_responses WHERE id=${input.id}::uuid`.execute(e)).rows[0];
 if(replay){if(replay.actorEmail!==user.email||String(replay.accountId)!==String(account.id)||replay.category!==input.category||String(replay.contactId??'')!==String(input.contactId??'')||String(replay.linkedMessageId??'')!==String(input.linkedMessageId??''))throw new CommunicationConflict('Ese registro ya existe para otro contacto. Reintentá desde cero.');return {id:String(replay.id)};}
 // Decision D1: reading the business is not enough to block all its contact; any other category keeps the read-level rule.
 if(input.category==='do_not_contact')assertCanRecordDoNotContact(user,account);
 if(input.category==='do_not_contact'&&!input.confirmDoNotContact)throw new CommunicationConflict('Confirmá que se bloquearán todos los contactos del negocio.');
 if(input.category==='do_not_contact'&&input.otherDetail)throw new Error('No contactar no admite una aclaración de Otra categoría.');
 if(input.category==='other'&&!input.otherDetail?.trim())throw new Error('Aclaración obligatoria para Otra respuesta.');
 if(input.contactId){const contact=await e.selectFrom('crmContacts').select(['id','deletedAt']).where('id','=',input.contactId).where('accountId','=',input.accountId).executeTakeFirst();if(!contact||contact.deletedAt)throw new Error('La persona no pertenece a este negocio.');}
 const responseId=(await sql<{id:string}>`INSERT INTO crm_communication_responses(id,account_id,original_account_id,contact_id,channel,recipient,recipient_name,destination_detail,linked_message_id,category,summary,exact_text,other_detail,actor_email) VALUES(${input.id}::uuid,${account.id},${account.id},${input.contactId},${input.channel},${input.recipient},${input.recipientName},${input.destination},${input.linkedMessageId}::uuid,${input.category},${input.summary},${input.exactText},${input.otherDetail},${user.email}) RETURNING id`.execute(e)).rows[0]!.id;
 await communicationJournal(e,{accountId:String(account.id),entityType:'response',entityId:responseId,action:'response_registered',actor:user,after:{category:input.category,summary:input.summary,exactText:input.exactText,channel:input.channel,recipient:input.recipient,recipientName:input.recipientName,destination:input.destination}});
 if(input.category==='do_not_contact'&&!account.doNotContact){
  await cancelRecontactTaskFor(e,{accountId:account.id,cause:'dnc'});
  await withAutomaticStateChange(e,'do_not_contact_response',()=>sql`UPDATE crm_accounts SET do_not_contact=true,updated_at=now() WHERE id=${account.id}`.execute(e));
  await communicationJournal(e,{accountId:String(account.id),entityType:'business',entityId:String(account.id),action:'do_not_contact_activated',actor:null,automatic:true,triggeredBy:user.email,after:{doNotContact:true,responseId}});
 }
 return {id:responseId};
}
async function startManual(e:Executor,input:Extract<CommunicationMutation,{action:'manual_start'}>,user:User){
 const {account}=await communicationContext(e,input.accountId,user,true);
 // Replay: a retry of a save whose answer was lost returns the same record. Only the same user, business and channel; anything else is a conflict that reveals nothing.
 const replay=(await sql<Message>`SELECT * FROM crm_messages WHERE id=${input.id}::uuid`.execute(e)).rows[0];
 if(replay){if(replay.ownerEmail!==user.email||String(replay.accountId)!==String(account.id)||replay.channel!==input.channel)throw new CommunicationConflict('Ese registro ya existe para otro contacto. Reintentá desde cero.');return replay;}
 if(account.archivedAt)throw new CommunicationForbidden('Desarchivá el negocio antes de iniciar un contacto.');
 if(account.doNotContact)throw new CommunicationForbidden('El negocio tiene No contactar activo.');
 const restriction=await activeRestriction(e,{accountId:String(account.id),contactId:input.contactId,channel:input.channel});
 if(restriction)throw new CommunicationForbidden('Este canal tiene una restricción activa: '+restriction.reason);
 assertContactPurpose(account,input.purpose,input.otherPurpose);
 // L1: the exact value «instagram» is the discriminator of composer attempts (spec 92), so a free-text destination never stores it.
 const typed=input.destination?.trim()??'',dest=typed.toLowerCase()===INSTAGRAM_DESTINATION?MANUAL_INSTAGRAM_DESTINATION:typed;
 const summary=input.channel==='call'?input.body.trim():null;
 if(input.channel==='call'&&!summary)throw new Error('El resumen de la llamada es obligatorio.');
 if(input.channel==='call'&&!input.result)throw new Error('Elegí si la llamada se realizó o no hubo contacto.');
 if(input.channel!=='call'&&input.result)throw new Error('Los intentos de redes y Otros se completan al finalizar.');
 if((input.channel==='social'||input.channel==='other')&&!dest)throw new Error('Indicá el perfil o destino utilizado.');
 const recipient=input.contactId?(await e.selectFrom('crmContacts').selectAll().where('id','=',input.contactId).where('accountId','=',input.accountId).where('deletedAt','is',null).executeTakeFirstOrThrow()):null;
 const template=input.templateId?await e.selectFrom('messageTemplates').selectAll().where('id','=',input.templateId).where('active','=',true).executeTakeFirstOrThrow():null;
 if(input.templateId&&input.channel==='call')throw new Error('Las llamadas no usan modelos.');
 if(template&&template.channel!==input.channel)throw new Error('El modelo no corresponde a este canal.');
 const scope=await businessScope(e,String(account.id));
 if(template){const mismatch=templateCompatibility(template,{channel:input.channel,verticals:scope.verticals,purpose:input.purpose});if(mismatch)throw new Error(mismatch);}
 if(input.templateId&&!template)throw new Error('El modelo fue desactivado o no existe.');
 if(template&&unresolvedTemplateVariables(input.body).length)throw new Error('Completá o quitá las variables pendientes antes de copiar el texto.');
 const contentHash=input.body?digest(input.body):null;
 if(input.channel!=='call'){
  const pending=(await sql<Message>`SELECT * FROM crm_messages WHERE account_id=${account.id} AND contact_id IS NOT DISTINCT FROM ${input.contactId}::bigint AND channel=${input.channel} AND recipient=${input.recipient} AND destination_detail IS NOT DISTINCT FROM ${dest} AND owner_email=${user.email} AND status='manual_pending' ORDER BY created_at DESC LIMIT 1 FOR UPDATE`.execute(e)).rows[0];
  if(pending){if(pending.contentHash===contentHash)return pending;throw new CommunicationConflict('Ya hay un intento pendiente para este destino. Marcá el anterior como No realizado antes de crear uno corregido.');}
 }
 const status=input.channel==='call'?input.result!:'manual_pending';
 const savedBody=input.channel==='call'||!template?'':input.body;
 let variantPicks:Record<string,string>={};
 if(template){const ctx=await templateContext(e,{account,template,user,contactId:input.contactId,contactName:recipient?.name??input.recipientName,phone:recipient?.phone??input.recipient,email:recipient?.email,channel:input.channel,purpose:input.purpose,variation:input.variation,scope});renderMessageTemplate(template.body,ctx,await messageVariables(e));variantPicks=ctx.__chosenPicks;}
 const templateSnapshot=template?{...template,version:digest({body:template.body,subject:template.subject}),finalBody:input.body,variantPicks}:null;
 const created=(await sql<Message>`INSERT INTO crm_messages(id,account_id,original_account_id,contact_id,channel,recipient,recipient_name,body,template_snapshot,owner_email,purpose,other_purpose,destination_detail,content_hash,summary,status,last_interaction_at,last_actor_email,completed_at,completed_by_email) VALUES(${input.id}::uuid,${account.id},${account.id},${input.contactId},${input.channel},${input.recipient},${input.recipientName||recipient?.name||account.nombre},${savedBody},${templateSnapshot?json(templateSnapshot):null}::text::jsonb,${user.email},${input.purpose},${input.otherPurpose},${dest},${contentHash},${summary},${status},now(),${user.email},${input.channel==='call'?new Date():null},${input.channel==='call'?user.email:null}) RETURNING *`.execute(e)).rows[0];
 await communicationJournal(e,{accountId:String(account.id),entityType:'interaction',entityId:created.id,action:input.channel==='call'?'contact_completed':'contact_started',actor:user,after:{channel:input.channel,status:created.status,purpose:input.purpose,recipient:created.recipient,recipientName:created.recipientName,destination:created.destinationDetail,content:created.templateSnapshot?.finalBody||created.body||null,summary:created.summary}});return created;
}
export async function renderFinal(e:Executor,m:Message,user:User){const {account}=await communicationContext(e,String(m.accountId),user,false);const classifications=await e.selectFrom('crmAccountClassifications').select('id').where('accountId','=',account.id).execute();const sender=user.fullName?.trim()||user.displayName;return {htmlBody:buildHospedaEmailHtml({bodyHtml:m.body,senderName:sender,senderEmail:user.email,subject:m.subject,vertical:account.tipo,verticalCount:classifications.length,logoUrl:(process.env.PUBLIC_APP_URL??'http://localhost:3001').replace(/\/$/,'')+'/hospeda-logo.jpg'}),textBody:buildHospedaEmailText({bodyText:htmlToPlainText(m.body),senderName:sender,senderEmail:user.email})};}
/**
 * Spec 96 §2.4 (D6): a fresh draft stores its final text (and the email html) exactly as `edit` would, so the composer opens on the final
 * view and an untouched email can be sent. A blank message, missing variables or unresolved material references keep them null: the
 * seller must edit and save first, as before.
 */
async function renderPreparedFinal<T extends Message>(e:Executor,m:T,user:User):Promise<T>{
 const plain=m.channel==='email'?htmlToPlainText(m.body):m.body;
 if(m.status!=='draft'||!plain.trim()||(m.channel==='email'&&!m.subject.trim())||[...unresolvedTemplateVariables(m.subject),...unresolvedTemplateVariables(m.body)].length||hasMaterialReferences({text:m.subject})||hasMaterialReferences({text:m.body}))return m;
 const body=m.channel==='email'?sanitizeEmail(m.body):m.body;
 const final=await renderFinal(e,{...m,body},user);
 const saved=(await sql<Message>`UPDATE crm_messages SET body=${body},html_body=${m.channel==='email'?final.htmlBody:null},text_body=${m.channel==='email'?final.textBody:body},updated_at=now() WHERE id=${m.id}::uuid RETURNING *`.execute(e)).rows[0]!;
 return {...m,...saved};
}
/** Records (or updates while it has no outcome) the activity of a message; `occurredAt` is when the contact happened (default now). */
async function activity(e:Executor,m:Message,user:User,result:string,occurredAt?:Date){
 const {account}=await communicationContext(e,String(m.accountId),user,false);
 const current=(await sql<{activityId:string|null;status:string}>`SELECT activity_id,status FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0];
 const replyInboundId=m.templateSnapshot?.inboundId;
 const replyActivity=replyInboundId&&!current?.activityId?await e.selectFrom('crmActivities').select('id').where('accountId','=',m.accountId).where('notes','=','Respuesta al email entrante '+replyInboundId).where('outcome','is',null).executeTakeFirst():undefined;
 const existingId=current?.activityId??m.activityId??replyActivity?.id;
 if(existingId){const providerResult=result.startsWith('Email aceptado')||result==='Rechazo de Brevo';if(!(providerResult&&['replied','rejected'].includes(current?.status??'')))await e.updateTable('crmActivities').set({result,...(occurredAt?{occurredAt}:{}),updatedAt:new Date()}).where('id','=',existingId).where('outcome','is',null).execute();return existingId;}
 const a=await e.insertInto('crmActivities').values({accountId:account.id,typeId:m.channel==='whatsapp'?'other':'message',title:m.channel==='whatsapp'?'Comunicación WhatsApp':isInstagramAttempt(m)?'Comunicación Instagram':'Comunicación '+m.channel,channel:m.channel,result,occurredAt:occurredAt??new Date(),contactIds:m.contactId?[m.contactId]:[],participants:m.recipientName,actorEmail:user.email,notes:'Snapshot de mensaje #'+m.id}).returning('id').executeTakeFirstOrThrow();
 await sql`UPDATE crm_messages SET activity_id=${a.id} WHERE id=${m.id}::uuid`.execute(e);
 return a.id;
}
/**
 * The time a send seen by the user script is stored with (spec 99 §3.2): the WhatsApp time, never after now() and, for an attempt,
 * never before the attempt was prepared. completed_at/updated_at keep now(): when it was registered in the CRM.
 */
const effectiveSentAt=(sentAt:Date)=>sql`GREATEST(LEAST(${sentAt}::timestamptz,now()),created_at)`;
/** Completes a WhatsApp manual attempt that the user script observed as sent, reusing CRM completion rules and journal effects. */
export async function completeUserscriptManual(e:Executor,{id,externalId,text,sentAt}:{id:string;externalId:string;text:string;sentAt:Date},user:User){
 const m=await messageFor(e,id,user,true);if(m.channel!=='whatsapp'||m.status!=='manual_pending')throw new CommunicationConflict('Este intento ya fue completado.');
 await assertAccountContactAllowed(e,String(m.accountId),m.contactId==null?null:String(m.contactId),'whatsapp');
 const at=(await sql<{at:Date}>`UPDATE crm_messages SET status='manual_sent',external_id=${externalId},body=${text},text_body=${text},summary=${text},completed_at=now(),completed_by_email=${user.email},last_interaction_at=${effectiveSentAt(sentAt)},last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid RETURNING last_interaction_at AS at`.execute(e)).rows[0]!.at;
 await activity(e,m,user,USERSCRIPT_CONFIRMED_RESULT,at);
 if(m.taskId)await e.updateTable('crmTasks').set({status:'completed',completedAt:new Date(),result:USERSCRIPT_CONFIRMED_RESULT,updatedAt:new Date()}).where('id','=',m.taskId).where('status','=','pending').execute();
 await markClientForCare(e,m,user);
 await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'contact_completed',actor:user,triggeredBy:'userscript',before:{status:m.status},after:{status:'manual_sent',externalId,sentAt:at}});
 return m.id;
}
/**
 * Completes a WhatsApp the seller opened from "Contactar" (status whatsapp_opened) with the message the user script saw as sent in that
 * chat, with the same effects as answering "Sí, lo envié": the prepared body stays, the text actually sent is kept in text_body/summary.
 * A WhatsApp already confirmed by hand (manual_sent without a WhatsApp id) is only linked to the message id, so it is not recorded twice.
 */
export async function completeUserscriptOpened(e:Executor,{id,externalId,text,sentAt,media=null}:{id:string;externalId:string;text:string;sentAt:Date;media?:'document'|'image'|'video'|'audio'|null},user:User){
 const m=await messageFor(e,id,user,true);if(m.channel!=='whatsapp')throw new CommunicationConflict('Este intento ya fue completado.');
 const linkedId=(await sql<{externalId:string|null}>`SELECT external_id FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0]?.externalId;
 if(m.status==='manual_sent'&&!linkedId){
  const updated=await sql<{id:string}>`UPDATE crm_messages SET external_id=${externalId},updated_at=now() WHERE id=${m.id}::uuid AND external_id IS NULL RETURNING id`.execute(e);
  if(!updated.rows[0])throw new CommunicationConflict('Este envío ya está vinculado a otro mensaje de WhatsApp.');
  await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'contact_linked',actor:user,triggeredBy:'userscript',after:{externalId}});
  return {id:m.id,linked:true};
 }
 if(m.status!=='whatsapp_opened')throw new CommunicationConflict('Este intento ya fue completado.');
 await assertAccountContactAllowed(e,String(m.accountId),m.contactId==null?null:String(m.contactId),'whatsapp');
 const at=(await sql<{at:Date}>`UPDATE crm_messages SET status='manual_sent',external_id=${externalId},text_body=${text},summary=${text},last_interaction_at=${effectiveSentAt(sentAt)},last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid RETURNING last_interaction_at AS at`.execute(e)).rows[0]!.at;
 await activity(e,m,user,USERSCRIPT_CONFIRMED_RESULT,at);
 if(m.taskId)await e.updateTable('crmTasks').set({status:'completed',completedAt:new Date(),result:USERSCRIPT_CONFIRMED_RESULT,updatedAt:new Date()}).where('id','=',m.taskId).where('status','=','pending').execute();
 await markClientForCare(e,m,user);
 await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'contact_resolved',actor:user,triggeredBy:'userscript',before:{status:m.status},after:{status:'manual_sent',externalId,source:'userscript',sentAt:at}});
 if(media==='document'||media==='image'){
  const switchRow=await e.selectFrom('appSettings').select('value').where('key','=','crm_userscript_attach_files').executeTakeFirst();let enabled=true;try{if(switchRow)enabled=JSON.parse(switchRow.value).enabled!==false}catch{enabled=true;}
  if(enabled){
   const shares=(await sql<{id:string;materialId:string;sentVersion:number|null;source:'file'|'url';fileName:string|null;mimeType:string|null;byteSize:number|null;kind:string;status:string;objectKey:string|null}>`SELECT s.id,s.material_id AS "materialId",s.sent_version AS "sentVersion",mt.source,v.file_name AS "fileName",v.mime_type AS "mimeType",v.byte_size AS "byteSize",mt.kind,mt.status,v.object_key AS "objectKey" FROM crm_sales_material_shares s JOIN crm_sales_materials mt ON mt.id=s.material_id LEFT JOIN crm_sales_material_versions v ON v.material_id=mt.id AND v.version=s.sent_version WHERE s.message_id=${m.id}::uuid AND s.revoked_at IS NULL AND s.sent_version IS NOT NULL ORDER BY s.created_at,s.id`.execute(e)).rows;
   const eligible=shares.map(s=>({share:s,eligible:whatsappAttachEligibility({source:s.source,title:'',fileName:s.fileName,mimeType:s.mimeType,byteSize:s.byteSize==null?null:Number(s.byteSize),enabled:s.kind==='deliverable'&&s.status==='active'&&!!s.objectKey}).eligible}));
   if(eligible.length===1&&whatsappAttachSingleEligible(shares.length,eligible[0]!.eligible)){const {share}=eligible[0]!;await sql`UPDATE crm_sales_material_shares SET attach=true,attached_version=${share.sentVersion} WHERE id=${share.id}::uuid`.execute(e);await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'material_file_attached',actor:user,triggeredBy:'userscript',after:{shareId:share.id,materialId:share.materialId,version:share.sentVersion}});}
  }
 }
 return {id:m.id,linked:false};
}
/** Records an already-sent WhatsApp message when no CRM manual attempt exists for it, with the WhatsApp time capped at now(). */
export async function registerUserscriptSent(e:Executor,v:{accountId:string;externalId:string;phone:string;title:string;text:string;sentAt:Date},user:User){
 await assertAccountContactAllowed(e,v.accountId,null,'whatsapp');
 const account=await e.selectFrom('crmAccounts').select('status').where('id','=',v.accountId).executeTakeFirstOrThrow();if(account.status==='new')throw new CommunicationForbidden('En estado Nuevo solo se permite verificar los datos.');
 const created=(await sql<Message>`INSERT INTO crm_messages(id,account_id,original_account_id,channel,recipient,recipient_name,body,text_body,owner_email,status,external_id,created_at,updated_at,last_interaction_at,last_actor_email) VALUES(${randomUUID()}::uuid,${v.accountId}::bigint,${v.accountId}::bigint,'whatsapp',${v.phone},${v.title},${v.text},${v.text},${user.email},'manual_sent',${v.externalId},${v.sentAt},now(),LEAST(${v.sentAt}::timestamptz,now()),${user.email}) ON CONFLICT(channel,external_id) WHERE external_id IS NOT NULL DO NOTHING RETURNING *`.execute(e)).rows[0];
 if(!created)return (await sql<{id:string}>`SELECT id::text AS id FROM crm_messages WHERE channel='whatsapp' AND external_id=${v.externalId}`.execute(e)).rows[0]?.id;
 await activity(e,created,user,USERSCRIPT_CONFIRMED_RESULT,created.lastInteractionAt??undefined);await markClientForCare(e,created,user);await communicationJournal(e,{accountId:v.accountId,entityType:'interaction',entityId:created.id,action:'contact_completed',actor:user,triggeredBy:'userscript',after:{status:'manual_sent',externalId:v.externalId,channel:'whatsapp',sentAt:created.lastInteractionAt}});return created.id;
}
/**
 * SQL condition on a send aliased `m`: a communication registered on the same business after the send covers it (spec 111: the
 * «¿Cómo salió?» of a send opens «Registrar comunicación», whose activity carries `how` and `outcome`).
 */
export const laterOutcomeCoversSend=sql<boolean>`EXISTS(SELECT 1 FROM crm_activities x WHERE x.account_id=m.account_id AND x.outcome IS NOT NULL AND x.deleted_at IS NULL AND x.created_at>=m.last_interaction_at)`;
/** A contact the seller left without «¿Cómo salió?»: it stays listed until a communication is registered on the business. */
export type PendingContactOutcome={id:string;accountId:string;accountName:string;contactId:string|null;channel:string;status:string;purpose:string|null;recipientName:string;lastInteractionAt:Date;externalId:string|null;destinationDetail:string|null;ownerEmail:string;confirmationSource:'userscript'|'instagram'|'manual';/** Sends in this item's group before the per-group cap ({@link FOLLOW_UP_GROUP_ITEM_LIMIT}); 1 for «¿Lo enviaste?», where each send is its own group. */groupTotal:number};
/**
 * One follow-up list: the items of its newest groups (up to the limit), the full `count` of sends and `groupCount`, neither of which
 * depends on the limit. An «Anotá cómo salió» group is one business (spec 111) and the limit counts groups, so a group never arrives
 * cut; for «¿Lo enviaste?» each send is its own group (`groupCount` = `count`).
 */
export type ContactFollowUpList={items:PendingContactOutcome[];count:number;groupCount:number};
/**
 * Spec 99 §3.6: «Envíos sin confirmar» (`unconfirmed`) and «Anotá cómo salió» (`outcomes`). Spec 100 §7: both hold only what has not
 * expired; `expired` holds the rest, with the same limit per list.
 */
export type ContactFollowUps={unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList;expired:{unconfirmed:ContactFollowUpList;outcomes:ContactFollowUpList}};
/**
 * The seller's own contacts since outcome tracking started (migration 028), split in two lists (spec 99 §3.6): `unconfirmed` (WhatsApp/
 * Instagram opened, manual attempt started) and `outcomes` (evidence without a later registered communication). She is the business's
 * responsible or an admin. A confirmed contact is resolved by a later registered communication on the business
 * ({@link laterOutcomeCoversSend}); an unconfirmed send is left out when No contactar blocks confirming it, while an Instagram attempt
 * waits for Meta's echo (15 min) or a WhatsApp open waits for the user script (5 min). Archived, merged or trashed businesses, drafts,
 * not-sent and uncertain sends never appear. With the database clock and without writing: outcomes are grouped by business; an
 * unconfirmed send expires 72 h after its open and an outcome group 7 days after its newest send. Each list is newest group first, cut
 * at `limit` groups, with its own `count` and `groupCount`. Spec 111: there are no managements and no delegated sends any more.
 */
export async function pendingContactFollowUps(e:Executor,{ownerEmail,isAdmin,accountId=null,limit=20}:{ownerEmail:string;isAdmin:boolean;accountId?:string|null;limit?:number}):Promise<ContactFollowUps>{
 const unconfirmedStatuses=[...UNCONFIRMED_FOLLOW_UP_STATUSES];
 const rows=(await sql<PendingContactOutcome&{unconfirmed:boolean;stale:boolean;total:string|number;groups:string|number;groupTotal:string|number;grank:string|number;gitem:string|number;groupAt:Date;groupId:string}>`WITH f AS (SELECT m.id,m.account_id,a.nombre AS account_name,m.contact_id,m.channel,m.status,m.purpose,m.recipient_name,m.last_interaction_at,m.external_id,m.destination_detail,m.owner_email,CASE WHEN m.external_id IS NOT NULL AND EXISTS(SELECT 1 FROM crm_communication_journal j WHERE j.entity_type='interaction' AND j.entity_id=m.id::text AND j.action IN ('contact_completed','contact_resolved') AND j.triggered_by_email='userscript') THEN 'userscript' WHEN m.external_id IS NOT NULL AND EXISTS(SELECT 1 FROM crm_communication_journal j WHERE j.entity_type='interaction' AND j.entity_id=m.id::text AND j.action IN ('contact_completed','contact_resolved') AND j.triggered_by_email='instagram-webhook') THEN 'instagram' ELSE 'manual' END AS "confirmationSource",m.status=ANY(${unconfirmedStatuses}::text[]) AS unconfirmed
  FROM crm_messages m JOIN crm_accounts a ON a.id=m.account_id
  WHERE m.owner_email=${ownerEmail} AND (${accountId}::bigint IS NULL OR m.account_id=${accountId}::bigint) AND m.status=ANY(${[...OUTCOME_READY_STATUSES]}::text[])
   -- Spec 111 migration 067 deletes this cutoff (management configuration): without it every send is eligible, never none.
   AND m.last_interaction_at>=coalesce((SELECT value::timestamptz FROM app_settings WHERE key='crm_contact_outcome_since'),'-infinity'::timestamptz)
   AND a.deleted_at IS NULL AND a.archived_at IS NULL AND a.merged_into_id IS NULL
   AND (${isAdmin} OR a.assigned_user_email=${ownerEmail})
   AND NOT (m.status='instagram_opened' AND m.last_interaction_at>now()-(${INSTAGRAM_ECHO_WAIT_MS}*interval '1 millisecond'))
   AND NOT (m.status='whatsapp_opened' AND m.last_interaction_at>now()-(${WHATSAPP_SCRIPT_WAIT_MS}*interval '1 millisecond'))
   AND (m.status<>ALL(${unconfirmedStatuses}::text[]) OR NOT a.do_not_contact)
   AND NOT EXISTS(SELECT 1 FROM crm_activities x WHERE x.id=m.activity_id AND x.outcome IS NOT NULL AND x.deleted_at IS NULL)
   AND NOT EXISTS(SELECT 1 FROM crm_communication_responses r WHERE r.linked_message_id=m.id AND r.category='do_not_contact')
   AND (m.status=ANY(${unconfirmedStatuses}::text[]) OR NOT ${laterOutcomeCoversSend})),
  g AS (SELECT f.*,CASE WHEN f.unconfirmed THEN f.last_interaction_at ELSE max(f.last_interaction_at) OVER p END AS group_at,CASE WHEN f.unconfirmed THEN f.id ELSE first_value(f.id) OVER (p ORDER BY f.last_interaction_at DESC,f.id DESC) END AS group_id FROM f WINDOW p AS (PARTITION BY f.unconfirmed,f.account_id)),
  s AS (SELECT g.*,g.group_at<now()-CASE WHEN g.unconfirmed THEN ${UNCONFIRMED_STALE_HOURS}*interval '1 hour' ELSE ${OUTCOME_STALE_DAYS}*interval '1 day' END AS stale FROM g),
  r AS (SELECT s.*,count(*) OVER (PARTITION BY s.unconfirmed,s.stale) AS total,count(*) OVER (PARTITION BY s.unconfirmed,s.stale,s.group_id) AS group_total,dense_rank() OVER (PARTITION BY s.unconfirmed,s.stale ORDER BY s.group_at DESC,s.group_id DESC) AS grank,row_number() OVER (PARTITION BY s.unconfirmed,s.stale,s.group_id ORDER BY s.last_interaction_at DESC,s.id DESC) AS gitem FROM s),
  t AS (SELECT r.*,max(r.grank) OVER (PARTITION BY r.unconfirmed,r.stale) AS groups FROM r)
  SELECT * FROM t WHERE grank<=${limit} AND gitem<=${FOLLOW_UP_GROUP_ITEM_LIMIT} ORDER BY last_interaction_at DESC,id DESC`.execute(e)).rows;
 const list=(unconfirmed:boolean,stale:boolean):ContactFollowUpList=>{const own=rows.filter(r=>r.unconfirmed===unconfirmed&&r.stale===stale);return {count:Number(own[0]?.total??0),groupCount:Number(own[0]?.groups??0),items:own.map(({unconfirmed:_u,stale:_s,total:_t,groups:_g,grank:_r,gitem:_n,groupAt:_a,groupId:_i,...r})=>({...r,id:String(r.id),accountId:String(r.accountId),contactId:r.contactId==null?null:String(r.contactId),groupTotal:Number(r.groupTotal)}))};};
 return {unconfirmed:list(true,false),outcomes:list(false,false),expired:{unconfirmed:list(true,true),outcomes:list(false,true)}};
}
/** Spec 97 §4.1: the learned chat page of an Instagram username for the Hospeda account, or null (then the computer opens the profile). */
export const instagramThreadOf=(e:Executor,recipient:string|null|undefined)=>instagramThreadFor(e,{viewer:instagramAccountUsername(),username:attemptUsername(recipient)});
/**
 * Adds the read-only Instagram flags to a prepared Instagram draft (spec 92 §2.6) and, since spec 97, `instagramThreadId` so «Copiar y abrir de
 * nuevo» lands on the chat page too; other channels pass through.
 */
async function withInstagramFlags<T extends Message>(e:Executor,m:T):Promise<T&{instagramAutoConfirm?:boolean;instagramShared?:boolean;instagramThreadId?:string|null}>{return isInstagramAttempt(m)?{...m,...await instagramComposerFlags(e,{accountId:String(m.accountId),recipient:m.recipient}),instagramThreadId:await instagramThreadOf(e,m.recipient)}:m;}
export async function mutateCommunication(db:Kysely<DB>,input:CommunicationMutation,user:User){
 if(input.action==='inbound_reply')return sendInboundReply(db,input,user);
 if(input.action==='dispatch')return dispatch(db,input,user);
 if(input.action==='auto_registration_void')return voidAutoRegistration(db,input,user);
 return db.transaction().execute(async e=>{
 await setWorkActor(e,user);
 // Serialize against fusion and concurrent contact restrictions: merges are excluded, and the affected business row is the mutex.
 await lockCommunication(e,communicationScope(input));
 // Template references ({{material:<uuid>}}) become one fresh share link per send (spec 89 §9).
 if(input.action==='prepare_general'){const prepared=await prepareGeneral(e,input,user);const resolved=await resolveTemplateMaterials(e,{message:prepared,user});return withInstagramFlags(e,await withMaterials(e,'freshDraft' in prepared?await renderPreparedFinal(e,resolved,user):resolved));}
 if(input.action==='material_add'||input.action==='material_remove'||input.action==='material_attach'||input.action==='material_retry_without_attachments')return mutateDraftMaterial(e,input,user);
 if(input.action==='manual_start')return startManual(e,input,user);
 if(input.action==='inbound_register'){
  const row=(await sql<{accountId:string|null;status:string;responseId:string|null;contactId:string|null;linkedMessageId:string|null;channel:string;fromAddress:string;fromName:string|null;textBody:string|null}>`SELECT account_id,status,response_id,contact_id,linked_message_id,channel,from_address,from_name,text_body FROM crm_inbound_messages WHERE id=${input.inboundId}::uuid FOR UPDATE`.execute(e)).rows[0];if(!row||!row.accountId)throw new Error('Email entrante inexistente');
  const accountId=String(row.accountId);
  if(row.status==='registered'&&row.responseId){await communicationContext(e,accountId,user,false);return {id:String(row.responseId),duplicate:true};}
  if(row.status!=='pending_review')throw new CommunicationConflict('Este email ya no está pendiente de revisión.');
  // Spec 99 §3.4: what the screen shows is what is saved. An omitted field (undefined) keeps the row's value; an explicit null clears it.
  const contactId=input.contactId===undefined?(row.contactId==null?null:String(row.contactId)):input.contactId;
  // «No, es una respuesta nueva» never takes the row's send.
  const linkedMessageId=input.linkedMessageId===undefined?(input.newReply||row.linkedMessageId==null?null:String(row.linkedMessageId)):input.linkedMessageId;
  if(input.newReply&&input.linkedMessageId)throw new Error('Una respuesta nueva no responde a un mensaje que mandaste.');
  // A chosen send must be a real send of this business (the list «Responde a» shows). registerInboundResponse checks the person.
  if(input.linkedMessageId){const send=(await sql`SELECT 1 FROM crm_messages WHERE id=${input.linkedMessageId}::uuid AND account_id=${accountId} AND status IN (${sql.join(CONTACT_EVIDENCE_STATUSES.map(s=>sql.lit(s)))})`.execute(e)).rows[0];if(!send)throw new Error('El mensaje elegido no es un envío de este negocio.');}
  const created=await registerInboundResponse(e,{id:input.id,accountId,contactId,channel:row.channel==='whatsapp'?'whatsapp':row.channel==='social'?'social':'email',recipient:String(row.fromAddress),recipientName:String(row.fromName||row.fromAddress),destination:String(row.fromAddress),linkedMessageId,category:input.category,summary:input.summary,exactText:String(row.textBody||'').slice(0,50000),otherDetail:input.otherDetail,confirmDoNotContact:input.confirmDoNotContact},user);
  await sql`UPDATE crm_inbound_messages SET status='registered',response_id=${created.id}::uuid,contact_id=${contactId},updated_at=now() WHERE id=${input.inboundId}::uuid`.execute(e);
  await communicationJournal(e,{accountId,entityType:'inbound',entityId:input.inboundId,action:'inbound_registered',actor:user,after:{status:'registered',responseId:created.id}});return created;
 }
 if(input.action==='inbound_dismiss'){
  const row=(await sql<{accountId:string|null;status:string}>`SELECT account_id,status FROM crm_inbound_messages WHERE id=${input.inboundId}::uuid FOR UPDATE`.execute(e)).rows[0];if(!row||!row.accountId)throw new Error('Email entrante inexistente');
  if(row.status!=='pending_review')throw new CommunicationConflict('Este email ya no está pendiente de revisión.');
  await communicationContext(e,String(row.accountId),user,true);
  await sql`UPDATE crm_inbound_messages SET status='dismissed',updated_at=now() WHERE id=${input.inboundId}::uuid`.execute(e);
  await communicationJournal(e,{accountId:String(row.accountId),entityType:'inbound',entityId:input.inboundId,action:'inbound_dismissed',actor:user,after:{status:'dismissed',reason:input.reason}});return {ok:true};
 }
 if(input.action==='email_resolve_uncertain'){
  if(user.role!=='admin')throw new CommunicationForbidden('Solo un administrador puede resolver un resultado incierto de email.');
  const m=await messageFor(e,input.messageId,user,true);
  const replay=(await sql<{afterValue:Record<string,unknown>}>`SELECT after_value AS "afterValue" FROM crm_communication_journal WHERE entity_type='interaction' AND entity_id=${m.id} AND action='email_uncertain_resolved' AND after_value->>'resolutionId'=${input.id} ORDER BY id DESC LIMIT 1`.execute(e)).rows[0];
  if(replay)return {ok:true,duplicate:true,message:(await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0]};
  const allowed=m.channel==='email'&&(m.status==='unknown'||m.status==='submitting'&&m.updatedAt.getTime()<Date.now()-15*60*1000);
  if(!allowed)throw new CommunicationConflict('Este email no tiene un resultado incierto que pueda resolverse; un envío en curso debe terminar primero.');
  const out=(await sql<{id:string;status:string}>`SELECT id,status FROM email_outbox WHERE id=${m.outboxId} FOR UPDATE`.execute(e)).rows[0];
  if(!out||!['unknown','submitting'].includes(out.status))throw new CommunicationConflict('El envío asociado ya no está en un estado incierto.');
  const before={status:m.status,outboxStatus:out.status};const status=input.outcome==='sent'?'accepted':'failed',outboxStatus=input.outcome==='sent'?'accepted':'error';
  await sql`UPDATE crm_messages SET status=${status},updated_at=now() WHERE id=${m.id}::uuid`.execute(e);
  await sql`UPDATE email_outbox SET status=${outboxStatus},last_error=${input.outcome==='not_sent'?input.reason:null},sent_at=CASE WHEN ${input.outcome==='sent'} THEN coalesce(sent_at,now()) ELSE sent_at END,updated_at=now() WHERE id=${out.id}`.execute(e);
  await activity(e,m,user,input.outcome==='sent'?'Email aceptado por proveedor · entrega no confirmada':'Email marcado como no enviado por un administrador');
  await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'email_uncertain_resolved',actor:user,before,after:{status,outboxStatus,outcome:input.outcome,reason:input.reason,resolutionId:input.id}});
  return {ok:true,message:(await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0]};
 }
 if(input.action==='manual_complete'){
  const m=await messageFor(e,input.id,user,true);if(m.status!=='manual_pending')throw new CommunicationConflict('Este intento ya fue completado.');
  if(!input.summary.trim())throw new Error('El resumen es obligatorio.');
  await sql`UPDATE crm_messages SET status=${input.result},summary=${input.summary},completed_at=now(),completed_by_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);
  if(input.result==='manual_sent')await markClientForCare(e,m,user);
  await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'contact_completed',actor:user,before:{status:m.status},after:{status:input.result,summary:input.summary}});
  return (await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0];
 }
 if(input.action==='cancel_draft')return cancelDraft(e,input,user);
 if(input.action==='edit'){
  const m=await messageFor(e,input.id,user,true);if(m.status!=='draft'||m.revision!==input.revision)throw new CommunicationConflict('El borrador cambió o ya fue utilizado.');
  await assertAccountContactAllowed(e,String(m.accountId),m.contactId==null?null:String(m.contactId),m.channel);
  const updated={...m,subject:input.subject.trim(),body:input.body};if(m.channel==='email'&&!updated.subject)throw new Error('Asunto obligatorio');if(!input.body.trim())throw new Error('Mensaje vacío');if([...unresolvedTemplateVariables(updated.subject),...unresolvedTemplateVariables(input.body)].length)throw new Error('Completá o quitá las variables pendientes del asunto y del mensaje antes de guardar.');if(hasMaterialReferences({text:updated.subject})||hasMaterialReferences({text:input.body}))throw new Error(UNRESOLVED_MATERIAL_MESSAGE);
  // Content is sanitized separately before preview and sending.
  const body=m.channel==='email'?sanitizeEmail(input.body):input.body;
  const final=await renderFinal(e,{...updated,body},user);
  return (await sql<Message>`UPDATE crm_messages SET subject=${updated.subject},body=${body},html_body=${m.channel==='email'?final.htmlBody:null},text_body=${m.channel==='email'?final.textBody:body},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid RETURNING *`.execute(e)).rows[0];
 }
 if(input.action==='restrict'){
  const {account}=await communicationContext(e,input.accountId,user,false);
  // Spec 104 D2 and spec 111 D9: adding only restricts, so the responsible of the business may (same rule as «Pidió no ser contactado»); lifting stays admin-only.
  assertCanRecordDoNotContact(user,account,RESTRICTION_RECORD_DENIED);
  if(account.doNotContact&&user.role!=='admin')throw new CommunicationForbidden(DO_NOT_CONTACT_READ_ONLY);
  if(input.contactId)await e.selectFrom('crmContacts').select('id').where('id','=',input.contactId).where('accountId','=',account.id).where('deletedAt','is',null).executeTakeFirstOrThrow();
  const created=await sql<{id:string}>`INSERT INTO crm_contact_restrictions(account_id,contact_id,channel,reason,actor_email,source,evidence) VALUES(${account.id},${input.contactId},${input.channel},${input.reason},${user.email},'manual',${input.reason}) RETURNING id`.execute(e);
  await communicationJournal(e,{accountId:String(account.id),entityType:'restriction',entityId:created.rows[0].id,action:'technical_restriction_added',actor:user,after:{channel:input.channel,contactId:input.contactId,reason:input.reason,source:'manual',evidence:input.reason}});
  return {ok:true};
 }
 if(input.action==='lift'){
  if(user.role!=='admin')throw new CommunicationForbidden('Solo admin puede levantar una restricción');
  const row=(await sql<any>`UPDATE crm_contact_restrictions SET lifted_at=now(),lifted_by=${user.email},lift_reason=${input.reason} WHERE id=${input.id} AND lifted_at IS NULL RETURNING *`.execute(e)).rows[0];if(row)await communicationJournal(e,{accountId:String(row.accountId),entityType:'restriction',entityId:String(row.id),action:'technical_restriction_lifted',actor:user,before:{channel:row.channel,reason:row.reason},after:{liftReason:input.reason}});return {ok:true};
 }

 });
}
// Allow only formatting supported by the editor; strip all other attributes/tags.
export function sanitizeEmail(source:string){return source.replace(/<(script|style|iframe|object)[\s\S]*?<\/\1\s*>/gi,'').replace(/<\/?([a-z0-9]+)\b[^>]*>/gi,(tag,name)=>{const n=String(name).toLowerCase();if(!['p','br','strong','b','em','i','s','u','ul','ol','li','blockquote','h1','h2','h3','hr','a'].includes(n))return '';if(tag.startsWith('</'))return '</'+n+'>';if(n==='a'){const match=tag.match(/href\s*=\s*["']([^"']*)["']/i);let href='';try{const u=new URL(match?.[1]??'');if(['https:','http:','mailto:'].includes(u.protocol))href=u.href.replaceAll('"','&quot;');}catch{}return href?'<a href="'+href+'">':'<a>'; }return '<'+n+'>';});}
async function dispatch(database:Kysely<DB>,input:Extract<CommunicationMutation,{action:'dispatch'}>,user:User){
 const claimed=await database.transaction().execute(async e=>{
  await setWorkActor(e,user);await lockCommunication(e,messageScope(input.id));
  const m=await messageFor(e,input.id,user,true);
  if(m.status!=='draft'){if(['submitting','unknown'].includes(m.status))throw new CommunicationConflict('Envío en curso o resultado incierto. No se reenvía: reconciliá con Brevo.');return {message:m,replay:true};}
  if(m.revision!==input.revision||!m.body.trim()||(m.channel==='email'&&(!m.htmlBody||!m.subject)))throw new CommunicationConflict('Guardá y revisá la vista previa final antes de enviar');
  await assertAccountContactAllowed(e,String(m.accountId),m.contactId==null?null:String(m.contactId),m.channel);
  const {account}=await communicationContext(e,String(m.accountId),user,false);const instagram=isInstagramAttempt(m);
  // Spec 92: the destination is the business username; a changed or removed username refuses the draft like a changed phone or email.
  if(instagram){if(instagramRecipient(account)!==m.recipient)throw new CommunicationConflict('Cambió el Instagram del negocio. Prepará un nuevo borrador.');}else{const currentValue=(await channelTarget(e,account,m.contactId==null?null:String(m.contactId),m.channel as 'email'|'whatsapp')).value.trim();if(currentValue!==m.recipient)throw new CommunicationConflict('Cambió el canal del contacto. Prepará un nuevo borrador.');}
  if(m.channel==='email'&&!z.string().email().safeParse(m.recipient).success)throw new Error('Email inválido');
  // Spec 89 §8.1: links checked and sent_version fixed in this same claim; a link the seller deleted from the text is revoked, never recorded as sent.
  const materials=await claimDraftMaterials(e,{message:m,user});const materialLog=materials.journal.length?{materials:materials.journal}:{};

  if(instagram){
   // Nothing is sent through Meta's API: the seller pastes the copied text in the chat and the echo (or her answer) confirms it.
   // The server only validates and returns the username; the client picks chat (phone) or profile (computer): instagramTarget.
   const username=instagramChatUrl({username:m.recipient})?attemptUsername(m.recipient):null;if(!username)throw new CommunicationConflict('Cambió el Instagram del negocio. Prepará un nuevo borrador.');
   await sql`UPDATE crm_messages SET status='instagram_opened',last_interaction_at=now(),last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);await activity(e,m,user,'Instagram abierto · envío no confirmado');await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'instagram_opened_unconfirmed',actor:user,before:{status:m.status},after:{status:'instagram_opened',recipient:m.recipient,recipientName:m.recipientName,content:m.textBody||m.body}});
   // D3: an echo of this text that arrived just before is merged into the attempt; nothing is opened then.
   // In a savepoint: if the merge fails the attempt stays a normal open (L2).
   const earlier=await withEchoSavepoint(e,()=>resolveEarlierInstagramEcho(e,{messageId:m.id,triggeredBy:user.email}));
   const current=earlier??(await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(e)).rows[0]!;
   return {message:current,replay:false,instagram:{username:earlier?null:username}};
  }
  if(m.channel==='whatsapp'){
   const normalized=normalizeField('telefono',m.recipient);const phone=normalized.normalized?.replace(/\D/g,'')??'';if(normalized.validity!=='valid'||phone.length<10||phone.length>15)throw new Error('Revisá el teléfono con código de país');
   await sql`UPDATE crm_messages SET status='whatsapp_opened',last_interaction_at=now(),last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);await activity(e,m,user,'WhatsApp abierto · envío no confirmado');await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'whatsapp_opened_unconfirmed',actor:user,before:{status:m.status},after:{status:'whatsapp_opened',recipient:m.recipient,recipientName:m.recipientName,content:m.body,...materialLog}});return {message:{...m,status:'whatsapp_opened'},replay:false};
  }
  if(!process.env.BREVO_API_KEY)throw new Error('BREVO_API_KEY no configurada');
  const settings=await e.selectFrom('appSettings').selectAll().where('key','in',['brevo_sender_name','brevo_sender_email','brevo_reply_to_email']).execute();const cfg=Object.fromEntries(settings.map(s=>[s.key,s.value]));const su=await e.selectFrom('users').select('senderEmail').where('id','=',user.id).executeTakeFirstOrThrow();const senderEmail=su.senderEmail?.trim()||cfg.brevo_sender_email;if(!senderEmail)throw new Error('Remitente Brevo no configurado');
  const out=await e.insertInto('emailOutbox').values({templateId:m.templateSnapshot?.id??null,recipientEmail:m.recipient,recipientName:m.recipientName||null,senderEmail,senderName:su.senderEmail?user.displayName:cfg.brevo_sender_name||'Hospeda',replyToEmail:su.senderEmail||cfg.brevo_reply_to_email||null,subject:m.subject,htmlBody:m.htmlBody!,textBody:m.textBody!,status:'submitting',attempts:1,requestedByUserId:user.id,requestedByEmail:user.email,requestedByName:user.displayName}).returningAll().executeTakeFirstOrThrow();
  await sql`UPDATE email_outbox SET request_key=${m.id}::uuid WHERE id=${out.id}`.execute(e);
  await sql`UPDATE crm_messages SET status='submitting',outbox_id=${out.id},last_interaction_at=now(),last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);
  await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'email_submission_started',actor:user,before:{status:m.status},after:{status:'submitting',outboxId:out.id,recipient:m.recipient,recipientName:m.recipientName,subject:m.subject,content:m.textBody||m.body,...materialLog}});
  return {message:{...m,outboxId:out.id},outbox:out,attachments:materials.attachments,replay:false};
 });
 const m=claimed.message;
 if(claimed.replay)return {message:m};
 if('instagram' in claimed&&claimed.instagram)return claimed.instagram.username?{message:m,username:claimed.instagram.username,threadId:await instagramThreadOf(database,'@'+claimed.instagram.username)}:{message:m,alreadyConfirmed:true};
 if(m.channel==='whatsapp'){const url=new URL('https://wa.me/'+normalizeField('telefono',m.recipient).normalized!.replace(/\D/g,''));url.searchParams.set('text',m.body);return {message:m,url:url.toString()};}
 const out=claimed.outbox!;let accepted=false;
 try{
  const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',signal:AbortSignal.timeout(20000),headers:{'api-key':process.env.BREVO_API_KEY!,'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify({sender:{email:out.senderEmail,name:out.senderName},to:[{email:m.recipient,...(m.recipientName?{name:m.recipientName}:{})}],...(out.replyToEmail?{replyTo:{email:out.replyToEmail}}:{}),subject:m.subject,htmlContent:m.htmlBody,textContent:m.textBody,tags:['hospeda-'+m.id],headers:{'X-Mailin-custom':'hospeda_outbox:'+out.id},...(claimed.attachments?.length?{attachment:claimed.attachments}:{})})});
  if(!r.ok){const reason=redactPresignedUrls({text:await r.text()}).slice(0,2000);await database.transaction().execute(async e=>{await lockCommunication(e,messageScope(m.id));await setWorkActor(e,user);await sql`UPDATE email_outbox SET status='error',last_error=${reason},updated_at=now() WHERE id=${out.id}`.execute(e);await sql`UPDATE crm_messages SET status=CASE WHEN status IN ('replied','rejected') THEN status ELSE 'failed' END,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);await activity(e,m,user,'Rechazo de Brevo');await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'brevo_rejected',actor:user,before:{status:'submitting'},after:{status:'failed',reason}});});return {message:(await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(database)).rows[0],error:'Brevo rechazó el envío'};}
  accepted=true;const data=await r.json() as {messageId?:string};const messageId=data.messageId??null;
  await database.transaction().execute(async e=>{await lockCommunication(e,messageScope(m.id));await setWorkActor(e,user);await sql`UPDATE email_outbox SET status='accepted',message_id=${messageId},sent_at=now(),updated_at=now() WHERE id=${out.id}`.execute(e);await sql`UPDATE crm_messages SET status=CASE WHEN status IN ('replied','rejected') THEN status ELSE 'accepted' END,updated_at=now() WHERE id=${m.id}::uuid`.execute(e);await activity(e,m,user,'Email aceptado por proveedor · entrega no confirmada');await markClientForCare(e,m,user);await markAttachedVersions(e,{messageId:m.id});await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'brevo_accepted',actor:user,after:{status:'accepted',deliveryConfirmed:false}});if(m.taskId)await e.updateTable('crmTasks').set({status:'completed',completedAt:new Date(),result:'Aceptado por proveedor',updatedAt:new Date()}).where('id','=',m.taskId).where('status','=','pending').execute();await reconcileEvents(e,out.id,{fresh:[]});});
  return {message:(await sql<Message>`SELECT * FROM crm_messages WHERE id=${m.id}::uuid`.execute(database)).rows[0]};
 }catch(error){
  // Never turn a post-acceptance error into permission to resend. A crashed process also leaves submitting.
  try{await database.transaction().execute(async e=>{await setWorkActor(e,user);const updated=await sql<{id:string}>`UPDATE crm_messages SET status='unknown',updated_at=now() WHERE id=${m.id}::uuid AND status='submitting' RETURNING id`.execute(e);await sql`UPDATE email_outbox SET status='unknown',last_error=${accepted?'Proveedor aceptó; reconciliar resultado':redactPresignedUrls({text:String(error)}).slice(0,1000)},updated_at=now() WHERE id=${out.id} AND status='submitting'`.execute(e);if(updated.rows[0])await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'email_result_uncertain',actor:user,before:{status:'submitting'},after:{status:'unknown',providerMayHaveAccepted:accepted}});});}catch{}
  throw new CommunicationConflict('Resultado incierto. No se reenvía este mensaje: revisar los logs y eventos de Brevo.');
 }
}
/**
 * Applies the Brevo events of one outbox row: adopts orphan events, then sets the status from the terminal event (spec 93 D4).
 * `messageId`: the message-id of the event being processed, adopted too (an outbox matched by tag may store another one).
 * `fresh`: fingerprints stored by this call. When given, the automatic restriction of a hard bounce is added only if the
 * terminal event is fresh or was adopted now, so replaying old evidence never re-adds a restriction an admin lifted.
 */
export async function reconcileEvents(e:Executor,outboxId:string,{messageId=null,fresh}:{messageId?:string|null;fresh?:readonly string[]}={}){
 const out=await e.selectFrom('emailOutbox').selectAll().where('id','=',outboxId).executeTakeFirstOrThrow();
 const adopted=(await sql<{fingerprint:string}>`UPDATE crm_email_events SET outbox_id=${outboxId} WHERE outbox_id IS NULL AND trim(both '<>' from message_id)=ANY(ARRAY[trim(both '<>' from ${out.messageId??''}),trim(both '<>' from ${messageId??''})]::text[]) AND trim(both '<>' from message_id)<>'' AND lower(recipient)=lower(${out.recipientEmail}) RETURNING fingerprint`.execute(e)).rows.map(r=>r.fingerprint);
 const events=(await sql<{event:string;occurredAt:Date;fingerprint:string}>`SELECT event,occurred_at,fingerprint FROM crm_email_events WHERE outbox_id=${outboxId} ORDER BY occurred_at,event`.execute(e)).rows;
 // Spec 93 D4: the latest terminal event wins, but a soft bounce never overrides a delivery (before or in the same second).
 const terminal=terminalEmailEvent({events});
 const beforeMessage=(await sql<Message>`SELECT * FROM crm_messages WHERE outbox_id=${outboxId}`.execute(e)).rows[0];
 if(terminal){const status=terminal.event==='delivered'?'delivery_confirmed':'failed';await sql`UPDATE email_outbox SET status=${status},updated_at=now() WHERE id=${outboxId} AND status IS DISTINCT FROM ${status}`.execute(e);await sql`UPDATE crm_messages SET status=${status},updated_at=now() WHERE outbox_id=${outboxId} AND status NOT IN ('replied','rejected') AND status<>${status}`.execute(e);if(beforeMessage&&!['replied','rejected'].includes(beforeMessage.status)&&beforeMessage.status!==status)await communicationJournal(e,{accountId:String(beforeMessage.accountId),entityType:'interaction',entityId:beforeMessage.id,action:'brevo_event_'+terminal.event,actor:null,automatic:true,triggeredBy:'brevo-webhook',before:{status:beforeMessage.status},after:{status,evidence:terminal.event}});}
 const message=(await sql<Message>`SELECT * FROM crm_messages WHERE outbox_id=${outboxId}`.execute(e)).rows[0];
 const newEvidence=!!terminal&&(!fresh||fresh.includes(terminal.fingerprint)||adopted.includes(terminal.fingerprint));
 if(message&&terminal&&newEvidence&&['hard_bounce','invalid_email'].includes(terminal.event)){
  const inserted=await sql<{id:string}>`INSERT INTO crm_contact_restrictions(account_id,contact_id,channel,reason,actor_email,source,evidence) SELECT ${message.accountId},${message.contactId},'email',${'Falla permanente confirmada por Brevo: '+terminal.event},'brevo-webhook','automatic',${JSON.stringify({event:terminal.event,outboxId,occurredAt:terminal.occurredAt})} WHERE NOT EXISTS(SELECT 1 FROM crm_contact_restrictions WHERE account_id=${message.accountId} AND contact_id IS NOT DISTINCT FROM ${message.contactId}::bigint AND channel='email' AND lifted_at IS NULL) RETURNING id`.execute(e);
  if(inserted.rows[0])await communicationJournal(e,{accountId:String(message.accountId),entityType:'restriction',entityId:inserted.rows[0].id,action:'technical_restriction_added',actor:null,automatic:true,triggeredBy:'brevo-webhook',after:{channel:'email',contactId:message.contactId,reason:terminal.event,source:'automatic',evidence:outboxId}});
 }
 if(message&&terminal?.event==='delivered'){
  const lifted=await sql<{id:string;reason:string}>`UPDATE crm_contact_restrictions SET lifted_at=now(),lifted_by='brevo-webhook',lift_reason='Recuperación confirmada por entrega de Brevo' WHERE account_id=${message.accountId} AND contact_id IS NOT DISTINCT FROM ${message.contactId}::bigint AND channel='email' AND source='automatic' AND lifted_at IS NULL RETURNING id,reason`.execute(e);
  for(const restriction of lifted.rows)await communicationJournal(e,{accountId:String(message.accountId),entityType:'restriction',entityId:restriction.id,action:'technical_restriction_lifted',actor:null,automatic:true,triggeredBy:'brevo-webhook',before:{reason:restriction.reason},after:{evidence:'delivery_confirmed'}});
 }
 // Writes only a changed result: a no-op update would still fire the activity audit and contact triggers.
 if(message?.activityId&&terminal&&!['replied','rejected'].includes(message.status)){const result=terminal.event==='delivered'?'Entrega confirmada por Brevo':'Rebote/fallo: '+terminal.event;await e.updateTable('crmActivities').set({result,updatedAt:new Date()}).where('id','=',message.activityId).where('outcome','is',null).where('result','is distinct from',result).execute();}
}
