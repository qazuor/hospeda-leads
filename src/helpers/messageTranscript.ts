// The transcript of a voice note that was registered before anybody transcribed it (the automatic registration saves it as «[audio 0:12]»).
import {sql} from 'kysely';
import {communicationJournal} from './communicationService';
import {assertBusinessAccess,CrmForbidden} from './crmPermissions';
import type {Executor} from './communicationService';
import type {User} from './User';

/** The fixed text the script gives an untranscribed voice note. Only this text is ever replaced. */
export const AUDIO_PLACEHOLDER=/^\s*\[audio(?: \d{1,3}(?::\d{2}){1,2})?\]\s*$/;
/** Same limit as a registered message. */
const TEXT_MAX=10_000;

/** Who may complete a note: the user who registered it (their own capture) while they can still see the business, or whoever can modify the business. */
async function canComplete(e:Executor,{accountId,capturedBy,user}:{accountId:string;capturedBy:string|null;user:User}):Promise<boolean>{
 try{await assertBusinessAccess(e,accountId,user,capturedBy!==user.email,false);return true;}catch(error){if(error instanceof CrmForbidden)return false;throw error;}
}

/** Whether transcribing a played WhatsApp note can still serve this user: it is not registered yet, or it is and {@link applyTranscript} would complete it. */
export async function needsTranscript(e:Executor,{accountId,externalId,user}:{accountId:string;externalId:string;user:User}):Promise<boolean>{
 const row=(await sql<{accountId:string|null;text:string|null;capturedBy:string|null;pending:boolean}>`SELECT i.account_id::text AS "accountId",i.text_body AS text,i.captured_by_email AS "capturedBy",EXISTS(SELECT 1 FROM crm_message_media mm WHERE mm.inbound_message_id=i.id AND mm.kind='audio' AND NOT mm.transcribed) AS pending FROM crm_inbound_messages i WHERE i.channel='whatsapp' AND i.external_id=${externalId}
  UNION ALL SELECT m.account_id::text,m.text_body,m.last_actor_email,EXISTS(SELECT 1 FROM crm_message_media mm WHERE mm.message_id=m.id AND mm.kind='audio' AND NOT mm.transcribed) FROM crm_messages m WHERE m.channel='whatsapp' AND m.external_id=${externalId} LIMIT 1`.execute(e)).rows[0];
 // Voided and not registered again by hand: the automatic registration will not take it back.
 if(!row)return (await sql`SELECT 1 FROM crm_auto_registrations WHERE channel='whatsapp' AND external_id=${externalId} AND voided_at IS NOT NULL LIMIT 1`.execute(e)).rows.length===0;
 return row.accountId===accountId&&row.pending&&AUDIO_PLACEHOLDER.test(row.text??'')&&canComplete(e,{accountId,capturedBy:row.capturedBy,user});
}

/**
 * Puts the transcript in the registered WhatsApp message it belongs to and marks its media row as transcribed. Returns false (and writes
 * nothing) when the message is not registered on this business, is not an untranscribed voice note, its text is no longer the placeholder or the
 * user may not complete it, so it is idempotent and never overwrites a text. The caller holds the business lock and has checked the origin of the transcript.
 * `crm_messages.revision` stays as it is: voiding an automatic registration compares it.
 */
export async function applyTranscript(e:Executor,{accountId,externalId,text,user}:{accountId:string;externalId:string;text:string;user:User}):Promise<boolean>{
 const value=text.trim().slice(0,TEXT_MAX);if(!value)return false;
 const media=(await sql<{id:string;inboundId:string|null;messageId:string|null}>`SELECT mm.id::text AS id,mm.inbound_message_id::text AS "inboundId",mm.message_id::text AS "messageId" FROM crm_message_media mm LEFT JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id LEFT JOIN crm_messages m ON m.id=mm.message_id WHERE mm.kind='audio' AND NOT mm.transcribed AND ((i.channel='whatsapp' AND i.external_id=${externalId} AND i.account_id=${accountId}::bigint) OR (m.channel='whatsapp' AND m.external_id=${externalId} AND m.account_id=${accountId}::bigint)) FOR UPDATE OF mm`.execute(e)).rows[0];
 if(!media)return false;
 const entityId=media.inboundId??media.messageId!;
 if(media.inboundId){
  const current=(await sql<{text:string|null;capturedBy:string|null}>`SELECT text_body AS text,captured_by_email AS "capturedBy" FROM crm_inbound_messages WHERE id=${entityId}::uuid FOR UPDATE`.execute(e)).rows[0];
  if(!current||!AUDIO_PLACEHOLDER.test(current.text??'')||!await canComplete(e,{accountId,capturedBy:current.capturedBy,user}))return false;
  await sql`UPDATE crm_inbound_messages SET text_body=${value},updated_at=now() WHERE id=${entityId}::uuid`.execute(e);
 }else{
  const current=(await sql<{body:string|null;text:string|null;summary:string|null;capturedBy:string|null}>`SELECT body,text_body AS text,summary,last_actor_email AS "capturedBy" FROM crm_messages WHERE id=${entityId}::uuid FOR UPDATE`.execute(e)).rows[0];
  if(!current||!AUDIO_PLACEHOLDER.test(current.text??'')||!await canComplete(e,{accountId,capturedBy:current.capturedBy,user}))return false;
  const replaced=(old:string|null)=>AUDIO_PLACEHOLDER.test(old??'')?value:old;
  await sql`UPDATE crm_messages SET text_body=${value},body=${replaced(current.body)},summary=${replaced(current.summary)},updated_at=now() WHERE id=${entityId}::uuid`.execute(e);
 }
 await sql`UPDATE crm_message_media SET transcribed=true,updated_at=now() WHERE id=${media.id}::uuid`.execute(e);
 await communicationJournal(e,{accountId,entityType:media.inboundId?'inbound':'interaction',entityId,action:'audio_transcribed',actor:user,triggeredBy:'userscript',after:{channel:'whatsapp',externalId}});
 return true;
}
