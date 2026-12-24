import {sql,type Kysely,type RawBuilder} from 'kysely';
import type {DB} from './schema';
import {lastContactLateral,nextTaskLateral,lastContactText,type LastContact} from './businessContactSummary';
import {multiFieldSearchSql,phoneSearchSql} from './searchSql';
import {businessCode,dayText} from './businessWorkflow';
import type {BusinessStatus} from './businessStatus';

/**
 * Spec 111 (D10, §Mis negocios modo básico): the seller's businesses with chips, search, city, rubro, «Ordenar por», last contact, next
 * step, unread replies and contact channels. Always over live businesses (not trashed, merged or archived). A seller starts on her own
 * (she is the responsible, also while she asks the admin for help) and, like an admin, can switch to all of them, the unassigned ones or one
 * responsible (owner decision 2026-12-19); the rows she cannot modify say so (`canModify`).
 */

import {myBusinessChips,myBusinessRubros,myBusinessSorts} from './workflowCatalogs';
export {myBusinessChips,myBusinessRubros,myBusinessSorts};
/** A chip key. */
export type MyBusinessChip=(typeof myBusinessChips)[number];
/** A sort key. */
export type MyBusinessSort=(typeof myBusinessSorts)[number];
/** Rows per page. */
export const MY_BUSINESSES_PAGE_SIZE=50;

/** Who the list is about: the seller herself, or (admin) every business, the unassigned ones or one responsible. */
export type MyBusinessScope={kind:'own';email:string}|{kind:'all'}|{kind:'none'}|{kind:'responsible';email:string};

/** One row of the basic list. */
export type MyBusinessRow={
 id:string;code:string;name:string;city:string|null;rubro:string|null;status:BusinessStatus;verified:boolean;doNotContact:boolean;unreadCount:number;
 lastContact:(LastContact&{text:{line:string;detail:string|null}})|null;noAnswerStreak:number;
 nextTask:{id:string;title:string;dueDate:string;overdue:boolean}|null;
 /** False on a business of someone else for a seller (read only): the list shows no contact actions for it. */canModify:boolean;
 channels:{whatsapp:string|null;phone:string|null;instagram:string|null;email:string|null};
};

/** SQL condition of the scope over the alias `a`. */
export function scopeSql({scope}:{scope:MyBusinessScope}):RawBuilder<boolean> {
 switch(scope.kind){
  case 'own':return sql<boolean>`a.assigned_user_email=${scope.email}`;
  case 'responsible':return sql<boolean>`a.assigned_user_email=${scope.email}`;
  case 'none':return sql<boolean>`a.assigned_user_email IS NULL`;
  case 'all':return sql<boolean>`true`;
 }
}

/** «Buscar por nombre, código, teléfono o calle»: name and address words, H{id}/{id}, business and person phones, Instagram; no accents, ñ ≠ n. */
export function myBusinessSearchSql({q}:{q:string}):RawBuilder<boolean> {
 return multiFieldSearchSql(['a.nombre','a.direccion'],q,{phoneColumns:['a.telefono','a.whatsapp'],instagramColumns:['a.perfil_instagram'],extra:token=>{
  const code=/^h?(\d{1,18})$/i.exec(token.trim());
  const person=phoneSearchSql('c.phone',token);
  const parts=[...(code?[sql<boolean>`a.id=${code[1]}::bigint`]:[]),...(person?[sql<boolean>`EXISTS(SELECT 1 FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND ${person})`]:[])];
  return parts.length?sql<boolean>`(${sql.join(parts,sql` OR `)})`:sql<boolean>`false`;
 }});
}

/** Unread incoming messages of the business for the user: the Bandeja rule (after the user's last visit, not automatic, not dismissed). */
const unreadLateral=({userId}:{userId:number})=>sql`LEFT JOIN LATERAL (
 SELECT count(*)::int AS unread,max(i.received_at) AS last_unread_at FROM crm_inbound_messages i
 LEFT JOIN crm_communication_reads r ON r.user_id=${userId} AND r.account_id=i.account_id
 WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)
) un ON true`;

/** Unread replies as the viewer may see them: an admin reads all, a seller only those of her own businesses («Te respondió» is not shown on someone else's). */
const unreadOf=({viewer,column}:{viewer:{email:string;role:'admin'|'user'};column:RawBuilder<unknown>})=>viewer.role==='admin'?sql`coalesce(${column},0)`:sql`CASE WHEN a.assigned_user_email=${viewer.email} THEN coalesce(${column},0) ELSE 0 END`;

/** Base CTE with every computed column the chips, the sort and the rows need. */
function baseCte({scope,viewer,q,city,rubro,today}:{scope:MyBusinessScope;viewer:{id:number;email:string;role:'admin'|'user'};q?:string;city?:string;rubro?:string;today:string}):RawBuilder<unknown> {
 const assignee=viewer.role==='admin'?null:viewer.email;
 const mineTask=assignee?sql`AND t.assigned_user_email=${assignee}`:sql``;
 const filters=[
  ...(q?.trim()?[myBusinessSearchSql({q:q.trim()})]:[]),
  ...(city?[sql<boolean>`a.ciudad=${city}`]:[]),
  ...(rubro?[sql<boolean>`EXISTS(SELECT 1 FROM crm_account_classifications ac WHERE ac.account_id=a.id AND ac.tipo=${rubro})`]:[]),
 ];
 return sql`base AS (
  SELECT a.id,a.nombre,a.ciudad,a.tipo,a.status,a.verified_at,a.do_not_contact,a.no_answer_streak,a.created_at,a.whatsapp,a.telefono,a.perfil_instagram,a.email,a.assigned_user_email,
   (SELECT c.phone FROM crm_contacts c WHERE c.account_id=a.id AND c.deleted_at IS NULL AND c.phone IS NOT NULL ORDER BY c.is_primary DESC,c.id LIMIT 1) AS person_phone,
   lc.kind AS lc_kind,lc.at AS lc_at,lc.channel AS lc_channel,lc.how AS lc_how,lc.outcome AS lc_outcome,
   nt.id AS nt_id,nt.title AS nt_title,nt.due_date AS nt_due,
   ${unreadOf({viewer,column:sql`un.unread`})} AS unread,un.last_unread_at,
   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.due_date<=${today}::date ${mineTask}) AS has_today,
   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL AND t.kind='retake' AND t.due_date<=${today}::date) AS has_retake,
   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.account_id=a.id AND t.status='pending' AND t.deleted_at IS NULL) AS has_pending
  FROM crm_accounts a
  ${lastContactLateral({accountId:sql`a.id`,alias:'lc'})}
  ${nextTaskLateral({accountId:sql`a.id`,assigneeEmail:assignee,alias:'nt'})}
  ${unreadLateral({userId:viewer.id})}
  WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND ${scopeSql({scope})}
  ${filters.length?sql`AND ${sql.join(filters,sql` AND `)}`:sql``}
 )`;
}

/** SQL predicate of each chip over the base CTE. */
const chipSql:Readonly<Record<MyBusinessChip,RawBuilder<boolean>>>={
 all:sql<boolean>`true`,replied:sql<boolean>`unread>0`,today:sql<boolean>`has_today`,never:sql<boolean>`status='new' AND lc_kind IS NULL`,
 contacted:sql<boolean>`status='contacted'`,in_conversation:sql<boolean>`status='in_conversation'`,interested:sql<boolean>`status='interested'`,retake:sql<boolean>`status='not_interested' AND has_retake`,
 clients:sql<boolean>`status IN ('client','trial','sold_pending')`,not_interested:sql<boolean>`status='not_interested'`,unverified:sql<boolean>`verified_at IS NULL`,
};

/** ORDER BY of each sort. «Lo urgente primero»: replied, overdue task, task today, Interesado without task, never contacted, the rest. */
function orderSql({sort,today}:{sort:MyBusinessSort;today:string}):RawBuilder<unknown> {
 switch(sort){
  case 'urgent':{
   const group=sql`CASE WHEN unread>0 THEN 1 WHEN nt_due<${today}::date THEN 2 WHEN nt_due=${today}::date THEN 3 WHEN status='interested' AND NOT has_pending THEN 4 WHEN status='new' AND lc_kind IS NULL THEN 5 ELSE 6 END`;
   // Never-contacted businesses have no assignment date on the row: the oldest created goes first.
   return sql`${group},CASE WHEN unread>0 THEN last_unread_at END DESC NULLS LAST,CASE WHEN ${group} IN (2,3,6) THEN nt_due END ASC NULLS LAST,CASE WHEN ${group}=5 THEN created_at END ASC NULLS LAST,lower(nombre),id`;
  }
  case 'last_contact_asc':return sql`lc_at ASC NULLS FIRST,lower(nombre),id`;
  case 'last_contact_desc':return sql`lc_at DESC NULLS LAST,lower(nombre),id`;
  case 'next_task':return sql`nt_due ASC NULLS LAST,lower(nombre),id`;
  case 'name':return sql`lower(nombre),id`;
  case 'recent':return sql`created_at DESC,id DESC`;
 }
}

type BaseRow={id:string;nombre:string;ciudad:string|null;tipo:string|null;status:BusinessStatus;verifiedAt:Date|null;doNotContact:boolean;noAnswerStreak:number;whatsapp:string|null;telefono:string|null;perfilInstagram:string|null;email:string|null;assignedUserEmail:string|null;personPhone:string|null;
 lcKind:LastContact['kind']|null;lcAt:Date|null;lcChannel:string|null;lcHow:string|null;lcOutcome:string|null;ntId:string|null;ntTitle:string|null;ntDue:Date|string|null;unread:number;total:string};

const toRow=(row:BaseRow,today:string,now:Date,viewer:{email:string;role:'admin'|'user'}):MyBusinessRow=>{
 const lastContact=row.lcKind&&row.lcAt?({kind:row.lcKind,at:row.lcAt,channel:row.lcChannel,how:row.lcHow,outcome:row.lcOutcome} as LastContact):null;
 const due=row.ntDue==null?null:dayText(row.ntDue);
 return {id:String(row.id),code:businessCode(row.id),name:row.nombre,city:row.ciudad,rubro:row.tipo,status:row.status,verified:!!row.verifiedAt,doNotContact:row.doNotContact,unreadCount:Number(row.unread),
  lastContact:lastContact?{...lastContact,text:lastContactText({lastContact,noAnswerStreak:row.noAnswerStreak,now})}:null,noAnswerStreak:row.noAnswerStreak,
  nextTask:row.ntId&&due?{id:String(row.ntId),title:row.ntTitle??'',dueDate:due,overdue:due<today}:null,
  channels:{whatsapp:row.whatsapp,phone:row.telefono??row.personPhone,instagram:row.perfilInstagram,email:row.email},canModify:viewer.role==='admin'||row.assignedUserEmail===viewer.email};
};

/** Count per chip under the same scope, search, city and rubro (the chip itself is not applied). */
export async function myBusinessCounts(database:Kysely<DB>,input:{scope:MyBusinessScope;viewer:{id:number;email:string;role:'admin'|'user'};q?:string;city?:string;rubro?:string;today:string}):Promise<Record<MyBusinessChip,number>> {
 // Positional aliases: the camel-case plugin would rename `not_interested` in the result row.
 const filters=myBusinessChips.map((chip,index)=>sql`count(*) FILTER (WHERE ${chipSql[chip]})::int AS ${sql.raw(`c${index}`)}`);
 const row=(await sql<Record<string,number>>`WITH ${baseCte(input)} SELECT ${sql.join(filters)} FROM base`.execute(database)).rows[0];
 return Object.fromEntries(myBusinessChips.map((chip,index)=>[chip,Number(row?.[`c${index}`]??0)])) as Record<MyBusinessChip,number>;
}

/** One page of the list, its total, the chip counts and the cities of the scope. */
export async function listMyBusinesses(database:Kysely<DB>,{scope,viewer,chip,q,city,rubro,sort,page,today,now=new Date()}:{scope:MyBusinessScope;viewer:{id:number;email:string;role:'admin'|'user'};chip:MyBusinessChip;q?:string;city?:string;rubro?:string;sort:MyBusinessSort;page:number;today:string;now?:Date}):Promise<{rows:MyBusinessRow[];total:number;counts:Record<MyBusinessChip,number>;cities:string[]}> {
 const filters={scope,viewer,q,city,rubro,today};
 const [rows,counts,cities]=await Promise.all([
  sql<BaseRow>`WITH ${baseCte(filters)} SELECT *,count(*) OVER() AS total FROM base WHERE ${chipSql[chip]} ORDER BY ${orderSql({sort,today})} LIMIT ${MY_BUSINESSES_PAGE_SIZE} OFFSET ${(page-1)*MY_BUSINESSES_PAGE_SIZE}`.execute(database),
  myBusinessCounts(database,filters),
  sql<{ciudad:string}>`SELECT DISTINCT a.ciudad FROM crm_accounts a WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND a.ciudad IS NOT NULL AND btrim(a.ciudad)<>'' AND ${scopeSql({scope})} ORDER BY a.ciudad`.execute(database),
 ]);
 const total=rows.rows[0]?Number(rows.rows[0].total):page>1?(await sql<{n:number}>`WITH ${baseCte(filters)} SELECT count(*)::int AS n FROM base WHERE ${chipSql[chip]}`.execute(database)).rows[0]?.n??0:0;
 return {rows:rows.rows.map(row=>toRow(row,today,now,viewer)),total:Number(total),counts,cities:cities.rows.map(row=>row.ciudad)};
}
