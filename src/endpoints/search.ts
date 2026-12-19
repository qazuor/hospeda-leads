import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {idSetSearchSql} from '../helpers/searchSql';
import {businessCode} from '../helpers/businessWorkflow';
import {businessCodeQuery,taskSummary} from '../helpers/commandSearch';
import {localDay} from '../helpers/workDates';
import type {BusinessStatus} from '../helpers/businessStatus';
import {errorJson,jsonResponse,queryParams} from '../helpers/workflowHttp';
import {searchQuery,type SearchResponse} from './search.schema';

/** Palette limit (§Ctrl+K: «hasta 8»). */
const LIMIT=8;

/**
 * Ctrl+K business match over the alias `a`: business name, city, email, phones and Instagram, active people (name, phone, email) and
 * live notes (`crm_account_notes`). One id set per table so each trigram index of migrations 032/070 applies; accent-insensitive, ñ ≠ n.
 */
export const paletteBusinessSearchSql=(q:string)=>idSetSearchSql([
 {key:'a.id',from:sql`crm_accounts s`,id:'s.id',columns:['s.nombre','s.ciudad','s.email'],phoneColumns:['s.telefono','s.whatsapp'],instagramColumns:['s.perfil_instagram']},
 {key:'a.id',from:sql`crm_contacts s`,id:'s.account_id',where:sql<boolean>`s.deleted_at IS NULL`,columns:['s.name','s.email'],phoneColumns:['s.phone']},
 {key:'a.id',from:sql`crm_account_notes s`,id:'s.account_id',where:sql<boolean>`s.deleted_at IS NULL`,columns:['s.body']},
],q);

/** GET /_api/search */
export async function get(request:Request){
 try{
  const {user}=await getServerUserSession(request);
  const {q}=searchQuery.parse(queryParams(request));
  const code=businessCodeQuery({q}),today=localDay();
  // Same visibility as «Ver ficha» (owner decision 2026-12-19): a seller finds every live business (someone else's open read only) and her own
  // archived ones, shown as such; admins every non-trashed, non-merged one. On someone else's business the task summary counts only her tasks.
  const admin=user.role==='admin';
  const scope=admin?sql<boolean>`true`:sql<boolean>`(a.assigned_user_email=${user.email} OR a.archived_at IS NULL)`;
  const taskScope=admin?sql<boolean>`true`:sql<boolean>`(a.assigned_user_email=${user.email} OR crm_tasks.assigned_user_email=${user.email})`;
  const match=code?sql<boolean>`(a.id=${code}::bigint OR ${paletteBusinessSearchSql(q)})`:paletteBusinessSearchSql(q);
  const rows=(await sql<{id:string;name:string;city:string|null;rubro:string|null;status:BusinessStatus;archived:boolean;doNotContact:boolean;pendingTasks:number;nextTaskDate:string|null}>`
   SELECT a.id::text AS id,a.nombre AS name,a.ciudad AS city,a.tipo AS rubro,a.status,a.archived_at IS NOT NULL AS archived,a.do_not_contact AS "doNotContact",
    coalesce(t.pending,0)::int AS "pendingTasks",t.next_due::text AS "nextTaskDate"
   FROM crm_accounts a
   LEFT JOIN LATERAL (SELECT count(*) AS pending,min(due_date) AS next_due FROM crm_tasks WHERE account_id=a.id AND status='pending' AND deleted_at IS NULL AND ${taskScope}) t ON true
   WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND ${scope} AND ${match}
   ORDER BY ${code?sql`(a.id=${code}::bigint) DESC,`:sql``}(a.archived_at IS NOT NULL),a.nombre,a.id LIMIT ${LIMIT}`.execute(db)).rows;
  const out:SearchResponse={businesses:rows.map(row=>({...row,code:businessCode(row.id),taskSummary:taskSummary({pendingTasks:row.pendingTasks,nextTaskDate:row.nextTaskDate,today}),url:`/accounts/${row.id}`}))};
  return jsonResponse(out);
 }catch(error){return errorJson(error);}
}
