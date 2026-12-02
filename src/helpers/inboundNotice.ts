import {sql} from 'kysely';
import type {Executor} from './communicationService';
import {createNotice} from './notices';

/** Link of the `business_replied` notice of one inbound message; it also identifies the notice, so one inbound never notifies twice. */
export const businessRepliedLink=({accountId,inboundId}:{accountId:string;inboundId:string}):string=>`/inbox?account=${accountId}&inbound=${inboundId}`;

/**
 * Spec 111 §Avisos: «Un negocio te responde». When a non-automatic incoming message (not a captured outgoing echo) becomes associated
 * with a business, its responsible gets a `business_replied` notice, subject to her preferences (`createNotice`). Runs in the caller's
 * transaction after the inbound row was stored or moved; an inbound that already has its notice is skipped, so receiving and a later
 * association (or a retry) never create it twice. Returns the notice id, or null when nothing was created.
 */
export async function notifyBusinessReplied(e:Executor,{inboundId}:{inboundId:string}):Promise<string|null>{
 const row=(await sql<{accountId:string|null;isAutomatic:boolean;isOutgoing:boolean;status:string;fromName:string|null;fromAddress:string;channel:string;nombre:string|null;assignedUserEmail:string|null}>`SELECT i.account_id::text AS "accountId",i.is_automatic AS "isAutomatic",coalesce(i.is_outgoing,false) AS "isOutgoing",i.status,i.from_name AS "fromName",i.from_address AS "fromAddress",i.channel,a.nombre,a.assigned_user_email AS "assignedUserEmail" FROM crm_inbound_messages i LEFT JOIN crm_accounts a ON a.id=i.account_id WHERE i.id=${inboundId}::uuid`.execute(e)).rows[0];
 if(!row?.accountId||row.isAutomatic||row.isOutgoing||row.status==='dismissed'||row.status==='voided'||!row.assignedUserEmail)return null;
 const link=businessRepliedLink({accountId:row.accountId,inboundId});
 const existing=(await sql`SELECT 1 FROM crm_notices WHERE kind='business_replied' AND link=${link} LIMIT 1`.execute(e)).rows[0];
 if(existing)return null;
 const channel=row.channel==='email'?'Email':row.channel==='whatsapp'?'WhatsApp':row.channel==='social'?'Instagram':'Mensaje';
 return createNotice(e,{userEmail:row.assignedUserEmail,kind:'business_replied',accountId:row.accountId,title:`${row.nombre??'Un negocio'} te respondió`,body:`${channel} · ${row.fromName||row.fromAddress}`,link});
}
