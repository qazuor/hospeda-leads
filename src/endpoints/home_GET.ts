import {sql} from 'kysely';
import {db} from '../helpers/db';
import {getServerUserSession} from '../helpers/getServerUserSession';
import {argentinaInstant,localDay} from '../helpers/workDates';
import {SENT_MESSAGE_STATUSES} from '../helpers/businessContactSummary';
import {myBusinessCounts,scopeSql} from '../helpers/myBusinesses';
import {addDaysTo,businessCode,dayText} from '../helpers/businessWorkflow';
import {currentDailyNotices,ensureDailyNotices,listUnreadNotices} from '../helpers/notices';
import {errorJson,jsonResponse} from '../helpers/workflowHttp';
import type {HomeTask,InboxBusinessRow,OutputType} from './home_GET.schema';

/** Monday (YYYY-MM-DD) of the Argentine week of `day`. */
export const weekStart=(day:string):string=>{const dow=new Date(`${day}T12:00:00Z`).getUTCDay();return addDaysTo(day,-((dow+6)%7));};

/**
 * GET /_api/home. Auth: session. «Tus números» (always the user's own businesses and contacts), «Para hoy» (≤ 6 tasks), «Últimos mensajes»
 * (≤ 5, one row per business), unread notices (today's daily notices are created lazily) and the «Por dónde seguir» counts.
 */
export async function handle(request:Request):Promise<Response> {
 try{
  const {user}=await getServerUserSession(request);
  const today=localDay(),tomorrow=addDaysTo(today,1),monday=weekStart(today);
  const bounds=[addDaysTo(monday,-7),monday,addDaysTo(monday,7)].map(day=>argentinaInstant(`${day}T00:00`));
  const scope={kind:'own' as const,email:user.email};
  const sent=sql.join(SENT_MESSAGE_STATUSES.map(status=>sql`${status}`));
  await ensureDailyNotices(db,{userEmail:user.email,today});
  const [contacts,statusCounts,taskCounts,tasks,messages,notices,counts]=await Promise.all([
   sql<{thisWeek:number;lastWeek:number}>`SELECT count(DISTINCT account_id) FILTER (WHERE at>=${bounds[1]})::int AS this_week,count(DISTINCT account_id) FILTER (WHERE at<${bounds[1]})::int AS last_week FROM (
     SELECT account_id,occurred_at AS at FROM crm_activities WHERE actor_email=${user.email} AND how IS NOT NULL AND deleted_at IS NULL AND occurred_at>=${bounds[0]} AND occurred_at<${bounds[2]}
     UNION ALL SELECT account_id,coalesce(completed_at,created_at) FROM crm_messages WHERE owner_email=${user.email} AND status IN (${sent}) AND coalesce(completed_at,created_at)>=${bounds[0]} AND coalesce(completed_at,created_at)<${bounds[2]}
    ) x`.execute(db),
   sql<{interested:number;clients:number;pending:number}>`SELECT count(*) FILTER (WHERE status='interested')::int AS interested,count(*) FILTER (WHERE status='client')::int AS clients,count(*) FILTER (WHERE status='sold_pending')::int AS pending
    FROM crm_accounts a WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND a.archived_at IS NULL AND ${scopeSql({scope})}`.execute(db),
   sql<{due:number;overdue:number}>`SELECT count(*) FILTER (WHERE due_date=${today}::date)::int AS due,count(*) FILTER (WHERE due_date<${today}::date)::int AS overdue FROM crm_tasks WHERE assigned_user_email=${user.email} AND status='pending' AND deleted_at IS NULL`.execute(db),
   db.selectFrom('crmTasks as t').leftJoin('crmAccounts as a','a.id','t.accountId').select(['t.id','t.title','t.dueDate','t.dueAt','t.kind','t.origin','t.accountId','a.nombre','a.ciudad'])
    .where('t.assignedUserEmail','=',user.email).where('t.status','=','pending').where('t.deletedAt','is',null).where(sql<boolean>`t.due_date<=${tomorrow}::date`)
    .orderBy('t.dueDate').orderBy(sql`t.due_at NULLS LAST`).orderBy('t.id').limit(6).execute(),
   sql<{accountId:string;nombre:string;receivedAt:Date;textBody:string;isOutgoing:boolean;channel:string;unread:number}>`SELECT last.account_id,a.nombre,last.received_at,last.text_body,last.is_outgoing,last.channel,
     (SELECT count(*)::int FROM crm_inbound_messages i LEFT JOIN crm_communication_reads r ON r.user_id=${user.id} AND r.account_id=i.account_id
      WHERE i.account_id=a.id AND NOT i.is_outgoing AND NOT i.is_automatic AND i.status IN ('pending_review','registered') AND (r.last_seen_at IS NULL OR i.received_at>r.last_seen_at)) AS unread
    FROM crm_accounts a
    JOIN LATERAL (SELECT i.account_id,i.received_at,i.text_body,i.is_outgoing,CASE WHEN i.channel='social' THEN 'instagram' ELSE i.channel END AS channel FROM crm_inbound_messages i
     WHERE i.account_id=a.id AND NOT i.is_automatic AND i.status IN ('pending_review','registered') ORDER BY i.received_at DESC LIMIT 1) last ON true
    WHERE a.deleted_at IS NULL AND a.merged_into_id IS NULL AND ${scopeSql({scope})} ORDER BY last.received_at DESC LIMIT 5`.execute(db),
   listUnreadNotices(db,{userEmail:user.email}),
   myBusinessCounts(db,{scope,viewer:user,today}),
  ]);
  const stats=statusCounts.rows[0],due=taskCounts.rows[0],contacted=contacts.rows[0];
  const homeTasks:HomeTask[]=tasks.map(task=>{const day=dayText(task.dueDate);return {id:String(task.id),title:task.title,dueDate:day,dueAt:task.dueAt,bucket:day<today?'overdue':day===today?'today':'tomorrow',kind:task.kind,origin:task.origin,
   account:task.accountId?{id:String(task.accountId),code:businessCode(task.accountId),name:task.nombre??'',city:task.ciudad??null}:null};});
  const rows:InboxBusinessRow[]=messages.rows.map(row=>({accountId:String(row.accountId),code:businessCode(row.accountId),name:row.nombre,unreadCount:Number(row.unread),lastAt:row.receivedAt,lastText:(row.textBody??'').slice(0,280),lastOutgoing:row.isOutgoing,channel:row.channel}));
  return jsonResponse({
   stats:{contactedThisWeek:contacted?.thisWeek??0,contactedLastWeek:contacted?.lastWeek??0,interested:stats?.interested??0,clients:stats?.clients??0,clientsPending:stats?.pending??0,tasksToday:due?.due??0,tasksOverdue:due?.overdue??0},
   tasks:homeTasks,messages:rows,notices:currentDailyNotices({notices,dueToday:due?.due??0,overdue:due?.overdue??0}),shortcuts:{replied:counts.replied,today:counts.today,never:counts.never,interested:counts.interested},
  } satisfies OutputType);
 }catch(error){return errorJson(error);}
}
