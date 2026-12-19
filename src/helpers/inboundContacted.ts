import {sql} from 'kysely';
import type {Executor} from './communicationService';

/**
 * Owner decision 2026-12-19 (B): a real reply from a business is evidence of a conversation, equivalent to «Hablamos», so a business in
 * «Nuevo» becomes «Contactado» by itself. Only a non-automatic incoming message that is not a captured outgoing echo counts, and only
 * the `new` status moves (an outbound message alone, a bounce or an auto-reply never do). Runs in the caller's transaction right after
 * the inbound row was stored or moved to the business; the status trigger journals it with origin `communication` (shown as automatic)
 * and the cause `inbound:<id>`. Returns true when the status changed.
 */
export async function markContactedOnInbound(e:Executor,{inboundId}:{inboundId:string}):Promise<boolean>{
 const row=(await sql<{accountId:string|null;isAutomatic:boolean;isOutgoing:boolean;status:string}>`SELECT i.account_id::text AS "accountId",i.is_automatic AS "isAutomatic",coalesce(i.is_outgoing,false) AS "isOutgoing",i.status FROM crm_inbound_messages i WHERE i.id=${inboundId}::uuid`.execute(e)).rows[0];
 if(!row?.accountId||row.isAutomatic||row.isOutgoing||row.status==='dismissed'||row.status==='voided')return false;
 const previous=(await sql<{origin:string|null;cause:string|null}>`SELECT current_setting('crm.state_change_origin',true) AS origin,current_setting('crm.state_change_cause',true) AS cause`.execute(e)).rows[0];
 await sql`SELECT set_config('crm.state_change_origin','communication',true),set_config('crm.state_change_cause',${`inbound:${inboundId}`},true)`.execute(e);
 try{
  const moved=await sql`UPDATE crm_accounts SET status='contacted',updated_at=now() WHERE id=${row.accountId}::bigint AND status='new' AND deleted_at IS NULL AND merged_into_id IS NULL RETURNING id`.execute(e);
  return moved.rows.length>0;
 }finally{await sql`SELECT set_config('crm.state_change_origin',${previous?.origin??''},true),set_config('crm.state_change_cause',${previous?.cause??''},true)`.execute(e);}
}
