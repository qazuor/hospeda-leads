import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB,CrmNoticeKind} from './schema';

/**
 * Spec 111 (§Avisos del CRM): in-CRM notices. `createNotice` respects the user's preferences (a missing key means «on»), the daily
 * notices (`tasks_today`, `task_overdue`) are created lazily on the first load of the Argentine day and are unique per user and day.
 * No email in 111 (D24).
 */

import {noticeKinds,noticeKindLabels} from './workflowCatalogs';
import {plural} from '../content/vocabulary';
export {noticeKinds,noticeKindLabels};
/** A notice kind as stored in `crm_notices.kind`. */
export type NoticeKind=(typeof noticeKinds)[number];
/** Stored preferences: kind → enabled. */
export type NoticePreferences=Partial<Record<NoticeKind,boolean>>;
/** A notice as the API returns it. */
export type Notice={id:string;kind:NoticeKind;accountId:string|null;title:string;body:string;link:string|null;createdAt:Date;readAt:Date|null};

/** Narrows an unknown value to a notice kind. */
export const isNoticeKind=(value:unknown):value is NoticeKind=>typeof value==='string'&&(noticeKinds as readonly string[]).includes(value);

/** Keeps only known kinds with boolean values from a stored `users.notice_preferences` value. */
export function parseNoticePreferences({value}:{value:unknown}):NoticePreferences {
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([key,enabled])=>isNoticeKind(key)&&typeof enabled==='boolean')) as NoticePreferences;
}

/** A notice is created unless the user turned its switch off; every kind is on by default. */
export const isNoticeEnabled=({preferences,kind}:{preferences:NoticePreferences;kind:NoticeKind}):boolean=>preferences[kind]!==false;

/** Every kind with its effective value, for the Configuración switches. */
export const effectiveNoticePreferences=({preferences}:{preferences:NoticePreferences}):Record<NoticeKind,boolean>=>Object.fromEntries(noticeKinds.map(kind=>[kind,isNoticeEnabled({preferences,kind})])) as Record<NoticeKind,boolean>;

type Executor=Kysely<DB>|Transaction<DB>;

/** Loads the stored preferences of one user (empty for an unknown user). */
export async function loadNoticePreferences(executor:Executor,{userEmail}:{userEmail:string}):Promise<NoticePreferences> {
 // Read as text: the camel-case plugin would rewrite the snake_case kind keys of the jsonb object.
 const row=await executor.selectFrom('users').select(sql<string>`notice_preferences::text`.as('raw')).where('email','=',userEmail).executeTakeFirst();
 return parseNoticePreferences({value:row?JSON.parse(row.raw):null});
}

/**
 * Creates a notice for `userEmail` when that kind is on for the user. Daily kinds need `day` and are inserted at most once per user and
 * day (a second call is a no-op). Returns the new id, or null when nothing was created. Runs in the caller's transaction.
 */
export async function createNotice(executor:Executor,{userEmail,kind,accountId=null,title,body='',link=null,day=null}:{userEmail:string|null|undefined;kind:NoticeKind;accountId?:string|null;title:string;body?:string;link?:string|null;day?:string|null}):Promise<string|null> {
 if(!userEmail)return null;
 if(!isNoticeEnabled({preferences:await loadNoticePreferences(executor,{userEmail}),kind}))return null;
 const daily=kind==='tasks_today'||kind==='task_overdue';
 if(daily&&!day)throw new Error('Los avisos diarios necesitan el día.');
 const conflict=daily?sql`ON CONFLICT (user_email,kind,day) WHERE kind IN ('tasks_today','task_overdue') DO NOTHING`:sql``;
 const row=(await sql<{id:string}>`INSERT INTO crm_notices(user_email,kind,account_id,title,body,link,day) VALUES(${userEmail},${kind},${accountId},${title},${body},${link},${day}::date) ${conflict} RETURNING id`.execute(executor)).rows[0];
 return row?String(row.id):null;
}

/** Title and body of the daily notices. */
export const dailyNoticeText={
 tasks_today:(count:number)=>({title:`Tenés ${plural(count,'tarea','tareas')} para hoy`,body:'Revisalas en Mis tareas.'}),
 task_overdue:(count:number)=>({title:`Tenés ${plural(count,'tarea vencida','tareas vencidas')}`,body:'Ponete al día o posponelas con un motivo.'}),
} as const;

/** Creates today's `tasks_today` / `task_overdue` notices for the user when there are such tasks and the switch is on (idempotent per day). */
export async function ensureDailyNotices(executor:Executor,{userEmail,today}:{userEmail:string;today:string}):Promise<void> {
 const counts=(await sql<{today:string;overdue:string}>`SELECT count(*) FILTER (WHERE due_date=${today}::date) AS today,count(*) FILTER (WHERE due_date<${today}::date) AS overdue
  FROM crm_tasks WHERE assigned_user_email=${userEmail} AND status='pending' AND deleted_at IS NULL`.execute(executor)).rows[0];
 const due=Number(counts?.today??0),overdue=Number(counts?.overdue??0);
 if(due>0)await createNotice(executor,{userEmail,kind:'tasks_today',...dailyNoticeText.tasks_today(due),link:'/tasks',day:today});
 if(overdue>0)await createNotice(executor,{userEmail,kind:'task_overdue',...dailyNoticeText.task_overdue(overdue),link:'/tasks',day:today});
}

/**
 * Today's daily notices only while they still hold (spec 111 smoke N5): a `task_overdue` / `tasks_today` notice disappears once the user
 * postponed or finished those tasks, and its title shows the current count. Other notices pass through.
 */
export function currentDailyNotices({notices,dueToday,overdue}:{notices:readonly Notice[];dueToday:number;overdue:number}):Notice[]{
 return notices.flatMap(notice=>{
  if(notice.kind==='task_overdue')return overdue>0?[{...notice,...dailyNoticeText.task_overdue(overdue)}]:[];
  if(notice.kind==='tasks_today')return dueToday>0?[{...notice,...dailyNoticeText.tasks_today(dueToday)}]:[];
  return [notice];
 });
}

/** Unread notices of the user, newest first (at most `limit`). */
export async function listUnreadNotices(executor:Executor,{userEmail,limit=50}:{userEmail:string;limit?:number}):Promise<Notice[]> {
 const rows=await executor.selectFrom('crmNotices').select(['id','kind','accountId','title','body','link','createdAt','readAt']).where('userEmail','=',userEmail).where('readAt','is',null).orderBy('createdAt','desc').orderBy('id','desc').limit(limit).execute();
 return rows.map(row=>({id:String(row.id),kind:row.kind,accountId:row.accountId==null?null:String(row.accountId),title:row.title,body:row.body,link:row.link,createdAt:row.createdAt,readAt:row.readAt}));
}
