import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import type {User} from './User';
import type {Message} from '../endpoints/communication.schema';
import {CommunicationConflict,communicationJournal,lockCommunication,messageFor} from './communicationService';
import {setWorkActor} from './workAudit';

/** Statuses of an attempt the script opened in the chat and nobody confirmed yet. */
export const SCRIPT_OPENED_STATUSES=['whatsapp_opened','instagram_opened'] as const;

/**
 * Spec 111 §Integraciones: `POST /_api/userscript/outcome` keeps only «No lo voy a enviar» (`manual_not_sent`). The `/_api/communication`
 * `outcome` action is gone, so the script closes its own opened attempt here: an opened WhatsApp or Instagram attempt of the user becomes
 * `manual_not_done`. It is not a contact: no activity, no task and no status change; only the communication journal records it. The result of a
 * conversation is registered with «Registrar comunicación» in the CRM.
 */
export async function markScriptAttemptNotSent(db:Kysely<DB>,{id}:{id:string},user:User):Promise<{message:Message}>{
 return db.transaction().execute(async e=>{
  await setWorkActor(e,user);
  const owner=(await sql<{accountId:string}>`SELECT account_id::text AS "accountId" FROM crm_messages WHERE id=${id}::uuid`.execute(e)).rows[0];
  if(!owner)throw new Error('Mensaje inexistente');
  await lockCommunication(e,async()=>({accountIds:[owner.accountId]}));
  const m=await messageFor(e,id,user,true);
  if(!(SCRIPT_OPENED_STATUSES as readonly string[]).includes(m.status))throw new CommunicationConflict('Este intento ya fue resuelto.');
  const updated=(await sql<Message>`UPDATE crm_messages SET status='manual_not_done',last_interaction_at=now(),last_actor_email=${user.email},revision=revision+1,updated_at=now() WHERE id=${m.id}::uuid RETURNING *`.execute(e)).rows[0]!;
  await communicationJournal(e,{accountId:String(m.accountId),entityType:'interaction',entityId:m.id,action:'contact_resolved',actor:user,before:{status:m.status},after:{status:'manual_not_done',event:'manual_not_sent'}});
  return {message:updated};
 });
}
