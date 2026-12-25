// The transcript of a voice note that was registered before anybody transcribed it (the automatic registration saves it as «[audio 0:12]»).
import {sql} from 'kysely';
import {communicationJournal} from './communicationService';
import type {Executor} from './communicationService';
import type {User} from './User';

/** The fixed text the script gives an untranscribed voice note. Only this text is ever replaced. */
export const AUDIO_PLACEHOLDER=/^\s*\[audio(?: \d{1,3}(?::\d{2}){1,2})?\]\s*$/;
/** Same limit as a registered message. */
const TEXT_MAX=10_000;

/**
 * Puts the transcript in the registered WhatsApp message it belongs to and marks its media row as transcribed. Returns false (and writes
 * nothing) when the message is not registered on this business, is not an untranscribed voice note or its text is no longer the placeholder,
 * so it is idempotent and never overwrites a text. The caller holds the business lock and has checked access and the origin of the transcript.
 * `crm_messages.revision` stays as it is: voiding an automatic registration compares it.
 */
export async function applyTranscript(e:Executor,{accountId,externalId,text,user}:{accountId:string;externalId:string;text:string;user:User}):Promise<boolean>{
 const value=text.trim().slice(0,TEXT_MAX);if(!value)return false;
 const media=(await sql<{id:string;inboundId:string|null;messageId:string|null}>`SELECT mm.id::text AS id,mm.inbound_message_id::text AS "inboundId",mm.message_id::text AS "messageId" FROM crm_message_media mm LEFT JOIN crm_inbound_messages i ON i.id=mm.inbound_message_id LEFT JOIN crm_messages m ON m.id=mm.message_id WHERE mm.kind='audio' AND NOT mm.transcribed AND ((i.channel='whatsapp' AND i.external_id=${externalId} AND i.account_id=${accountId}::bigint) OR (m.channel='whatsapp' AND m.external_id=${externalId} AND m.account_id=${accountId}::bigint)) FOR UPDATE OF mm`.execute(e)).rows[0];
 if(!media)return false;
 const entityId=media.inboundId??media.messageId!;
 if(media.inboundId){
  const current=(await sql<{text:string|null}>`SELECT text_body AS text FROM crm_inbound_messages WHERE id=${entityId}::uuid FOR UPDATE`.execute(e)).rows[0];
  if(!AUDIO_PLACEHOLDER.test(current?.text??''))return false;
  await sql`UPDATE crm_inbound_messages SET text_body=${value},updated_at=now() WHERE id=${entityId}::uuid`.execute(e);
 }else{
  const current=(await sql<{body:string|null;text:string|null;summary:string|null}>`SELECT body,text_body AS text,summary FROM crm_messages WHERE id=${entityId}::uuid FOR UPDATE`.execute(e)).rows[0];
  if(!AUDIO_PLACEHOLDER.test(current?.text??''))return false;
  const replaced=(old:string|null)=>AUDIO_PLACEHOLDER.test(old??'')?value:old;
  await sql`UPDATE crm_messages SET text_body=${value},body=${replaced(current!.body)},summary=${replaced(current!.summary)},updated_at=now() WHERE id=${entityId}::uuid`.execute(e);
 }
 await sql`UPDATE crm_message_media SET transcribed=true,updated_at=now() WHERE id=${media.id}::uuid`.execute(e);
 await communicationJournal(e,{accountId,entityType:media.inboundId?'inbound':'interaction',entityId,action:'audio_transcribed',actor:user,triggeredBy:'userscript',after:{channel:'whatsapp',externalId}});
 return true;
}
