import {sql} from 'kysely';
import type {Executor} from './communicationService';

/**
 * Owner decision 2026-12-19 (B): a real reply from a business is evidence of a conversation, equivalent to «Hablamos», so a business in
 * «Nuevo» or «Contactado» becomes «En conversación» by itself (statuses redefined on 2026-12-24). Only a non-automatic incoming message that is not a captured outgoing echo counts, and only
 * `new` and `contacted` move (a send alone only reaches Contactado, through the message trigger of migration 090; a bounce or an auto-reply never count). Runs in the caller's transaction right after
 * the inbound row was stored or moved to the business; the status trigger journals it with origin `communication` (shown as automatic)
 * and the cause `inbound:<id>`. Since 19/12/2026 whoever registers the reply moves it, also on a business that is not hers. Returns true when the status changed.
 */
export async function markInConversationOnInbound(e:Executor,{inboundId}:{inboundId:string}):Promise<boolean>{
 const row=(await sql<{accountId:string|null;isAutomatic:boolean;isOutgoing:boolean;status:string}>`SELECT i.account_id::text AS "accountId",i.is_automatic AS "isAutomatic",coalesce(i.is_outgoing,false) AS "isOutgoing",i.status FROM crm_inbound_messages i WHERE i.id=${inboundId}::uuid`.execute(e)).rows[0];
 if(!row?.accountId||row.isAutomatic||row.isOutgoing||row.status==='dismissed'||row.status==='voided')return false;
 const previous=(await sql<{origin:string|null;cause:string|null}>`SELECT current_setting('crm.state_change_origin',true) AS origin,current_setting('crm.state_change_cause',true) AS cause`.execute(e)).rows[0];
 await sql`SELECT set_config('crm.state_change_origin','communication',true),set_config('crm.state_change_cause',${`inbound:${inboundId}`},true)`.execute(e);
 try{
  const moved=await sql`UPDATE crm_accounts SET status='in_conversation',updated_at=now() WHERE id=${row.accountId}::bigint AND status IN ('new','contacted') AND deleted_at IS NULL AND merged_into_id IS NULL RETURNING id`.execute(e);
  return moved.rows.length>0;
 }finally{await sql`SELECT set_config('crm.state_change_origin',${previous?.origin??''},true),set_config('crm.state_change_cause',${previous?.cause??''},true)`.execute(e);}
}

/**
 * Voiding the auto-registration of a reply undoes the move to En conversación it caused, but only while that change is still the latest
 * status change of the business (a later manual or communication change wins). It
 * returns to Contactado when it was there or a confirmed attempt remains, otherwise to Nuevo. Journaled with the cause `void:inbound:<id>`.
 * Returns a note for the void's `skipped` list when the status was kept, or null.
 */
export async function revertInConversationOnVoid(e:Executor,{inboundId,accountId}:{inboundId:string;accountId:string}):Promise<string|null>{
 const last=(await sql<{cause:string|null;before:string|null}>`SELECT metadata->>'cause' AS cause,metadata->'before'->>'status' AS before FROM crm_commercial_journal WHERE account_id=${accountId}::bigint AND action='business_status_changed' ORDER BY id DESC LIMIT 1`.execute(e)).rows[0];
 if(last?.cause!==`inbound:${inboundId}`)return null;
 // Another live reply from the business still proves the conversation, so the status stays.
 const other=(await sql<{id:string}>`SELECT id::text FROM crm_inbound_messages WHERE account_id=${accountId}::bigint AND id<>${inboundId}::uuid AND status IN ('pending_review','registered') AND NOT is_automatic AND NOT coalesce(is_outgoing,false) LIMIT 1`.execute(e)).rows[0];
 if(other)return 'El negocio sigue En conversación porque tiene otra respuesta registrada.';
 const previous=(await sql<{origin:string|null;cause:string|null}>`SELECT current_setting('crm.state_change_origin',true) AS origin,current_setting('crm.state_change_cause',true) AS cause`.execute(e)).rows[0];
 await sql`SELECT set_config('crm.state_change_origin','communication',true),set_config('crm.state_change_cause',${`void:inbound:${inboundId}`},true)`.execute(e);
 try{
  const moved=await sql`UPDATE crm_accounts SET status=CASE WHEN ${last.before}::text='contacted' OR EXISTS(SELECT 1 FROM crm_messages m WHERE m.account_id=crm_accounts.id AND crm_message_is_attempt(m.status)) THEN 'contacted' ELSE 'new' END,updated_at=now() WHERE id=${accountId}::bigint AND status='in_conversation' RETURNING id`.execute(e);
  return moved.rows.length?null:'El negocio no volvió a su estado anterior porque su estado cambió después del registro.';
 }finally{await sql`SELECT set_config('crm.state_change_origin',${previous?.origin??''},true),set_config('crm.state_change_cause',${previous?.cause??''},true)`.execute(e);}
}
