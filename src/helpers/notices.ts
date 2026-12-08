import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB,CrmNoticeKind} from './schema';
import {noticeEmailDueAt} from './noticeSchedule';

/**
 * Spec 111 (§Avisos del CRM): in-CRM notices. `createNotice` respects the user's preferences (a missing key means «on»), the daily
 * notices (`tasks_today`, `task_overdue`) are created lazily on the first load of the Argentine day and are unique per user and day.
 * Spec 115 adds two delivery channels (Web Push and a fallback email), each with its own preferences next to the in-CRM ones.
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

/** Where a notice reaches the user: `crm` is the in-CRM list (`users.notice_preferences`), the others are spec 115 deliveries. */
export type NoticeChannel='crm'|'push'|'email';
/** Daily notices: no email of their own, they go in the 08:00 summary (spec 115 D4). */
export const DAILY_NOTICE_KINDS=['tasks_today','task_overdue'] as const satisfies readonly NoticeKind[];
/** True for the daily kinds. */
export const isDailyNoticeKind=(kind:NoticeKind):boolean=>(DAILY_NOTICE_KINDS as readonly string[]).includes(kind);
/** A key of `users.notice_email_preferences`. */
export type EmailNoticeKey=Exclude<NoticeKind,(typeof DAILY_NOTICE_KINDS)[number]>|'daily_summary';
/** Email switches: every non-daily kind plus the 08:00 summary. */
export const EMAIL_NOTICE_KEYS=[...noticeKinds.filter(kind=>!isDailyNoticeKind(kind)),'daily_summary'] as readonly EmailNoticeKey[];
/** Narrows an unknown value to an email switch key. */
export const isEmailNoticeKey=(value:unknown):value is EmailNoticeKey=>typeof value==='string'&&EMAIL_NOTICE_KEYS.includes(value as EmailNoticeKey);
/** Stored email preferences: key → enabled. */
export type EmailNoticePreferences=Partial<Record<EmailNoticeKey,boolean>>;
/** The three stored preference sets of one user. */
export type NoticeChannelPreferences={crm:NoticePreferences;push:NoticePreferences;email:EmailNoticePreferences};
/** Effective delivery switches, as `GET /_api/notices` returns them in `channels`. */
export type EffectiveNoticeChannels={push:Record<NoticeKind,boolean>;email:Record<EmailNoticeKey,boolean>};

/** Keeps only email switch keys with boolean values from a stored `users.notice_email_preferences` value. */
export function parseEmailNoticePreferences({value}:{value:unknown}):EmailNoticePreferences {
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([key,enabled])=>isEmailNoticeKey(key)&&typeof enabled==='boolean')) as EmailNoticePreferences;
}

/** A channel is on for a key unless the user switched it off; a missing key means «on». */
export function isChannelEnabled({preferences,channel,key}:{preferences:NoticeChannelPreferences;channel:NoticeChannel;key:NoticeKind|EmailNoticeKey}):boolean {
 const stored:Partial<Record<string,boolean>>=preferences[channel];
 return stored[key]!==false;
}

/** Every push kind and email key with its effective value, for the Configuración columns. */
export function effectiveNoticeChannels({preferences}:{preferences:NoticeChannelPreferences}):EffectiveNoticeChannels {
 return {
  push:Object.fromEntries(noticeKinds.map(key=>[key,preferences.push[key]!==false])) as Record<NoticeKind,boolean>,
  email:Object.fromEntries(EMAIL_NOTICE_KEYS.map(key=>[key,preferences.email[key]!==false])) as Record<EmailNoticeKey,boolean>,
 };
}

/**
 * Delivery columns of a new notice (spec 115 §5.2): non-daily notices get an email due time; daily ones never mail on their own.
 * With `push: false` the notice is marked as pushed right away and never goes out as a notification.
 */
export function noticeDeliveryValues({kind,push,now}:{kind:NoticeKind;push:boolean;now:Date}):{emailDueAt:Date|null;pushedAt:Date|null} {
 return {emailDueAt:isDailyNoticeKind(kind)?null:noticeEmailDueAt({createdAt:now}),pushedAt:push?null:now};
}

type Executor=Kysely<DB>|Transaction<DB>;

/** Loads the stored preferences of one user (empty for an unknown user). */
export async function loadNoticePreferences(executor:Executor,{userEmail}:{userEmail:string}):Promise<NoticePreferences> {
 // Read as text: the camel-case plugin would rewrite the snake_case kind keys of the jsonb object.
 const row=await executor.selectFrom('users').select(sql<string>`notice_preferences::text`.as('raw')).where('email','=',userEmail).executeTakeFirst();
 return parseNoticePreferences({value:row?JSON.parse(row.raw):null});
}

/** Loads the three preference sets of one user (all empty for an unknown user). */
export async function loadNoticeChannelPreferences(executor:Executor,{userEmail}:{userEmail:string}):Promise<NoticeChannelPreferences> {
 // Read as text: the camel-case plugin would rewrite the snake_case kind keys of the jsonb objects.
 const row=await executor.selectFrom('users').select([sql<string>`notice_preferences::text`.as('crm'),sql<string>`notice_push_preferences::text`.as('push'),sql<string>`notice_email_preferences::text`.as('email')]).where('email','=',userEmail).executeTakeFirst();
 return {
  crm:parseNoticePreferences({value:row?JSON.parse(row.crm):null}),
  push:parseNoticePreferences({value:row?JSON.parse(row.push):null}),
  email:parseEmailNoticePreferences({value:row?JSON.parse(row.email):null}),
 };
}

/**
 * Creates a notice for `userEmail` when that kind is on for the user. Daily kinds need `day` and are inserted at most once per user and
 * day (a second call is a no-op). Returns the new id, or null when nothing was created. Runs in the caller's transaction.
 * Spec 115: non-daily notices get `email_due_at`; `push: false` (default true) stores it as already pushed, so no notification goes out.
 */
export async function createNotice(executor:Executor,{userEmail,kind,accountId=null,title,body='',link=null,day=null,push=true}:{userEmail:string|null|undefined;kind:NoticeKind;accountId?:string|null;title:string;body?:string;link?:string|null;day?:string|null;push?:boolean}):Promise<string|null> {
 if(!userEmail)return null;
 if(!isNoticeEnabled({preferences:await loadNoticePreferences(executor,{userEmail}),kind}))return null;
 const daily=kind==='tasks_today'||kind==='task_overdue';
 if(daily&&!day)throw new Error('Los avisos diarios necesitan el día.');
 const conflict=daily?sql`ON CONFLICT (user_email,kind,day) WHERE kind IN ('tasks_today','task_overdue') DO NOTHING`:sql``;
 const {emailDueAt,pushedAt}=noticeDeliveryValues({kind,push,now:new Date()});
 const row=(await sql<{id:string}>`INSERT INTO crm_notices(user_email,kind,account_id,title,body,link,day,email_due_at,pushed_at) VALUES(${userEmail},${kind},${accountId},${title},${body},${link},${day}::date,${emailDueAt}::timestamptz,${pushedAt}::timestamptz) ${conflict} RETURNING id`.execute(executor)).rows[0];
 return row?String(row.id):null;
}

/** Title and body of the daily notices. */
export const dailyNoticeText={
 tasks_today:(count:number)=>({title:`Tenés ${plural(count,'tarea','tareas')} para hoy`,body:'Revisalas en Mis tareas.'}),
 task_overdue:(count:number)=>({title:`Tenés ${plural(count,'tarea vencida','tareas vencidas')}`,body:'Ponete al día o posponelas con un motivo.'}),
} as const;

/**
 * Creates today's `tasks_today` / `task_overdue` notices for the user when there are such tasks and the switch is on (idempotent per day).
 * `push` (default false) lets them go out as notifications: only the 08:00 process passes true (spec 115 D11).
 */
export async function ensureDailyNotices(executor:Executor,{userEmail,today,push=false}:{userEmail:string;today:string;push?:boolean}):Promise<void> {
 const counts=(await sql<{today:string;overdue:string}>`SELECT count(*) FILTER (WHERE due_date=${today}::date) AS today,count(*) FILTER (WHERE due_date<${today}::date) AS overdue
  FROM crm_tasks WHERE assigned_user_email=${userEmail} AND status='pending' AND deleted_at IS NULL`.execute(executor)).rows[0];
 const due=Number(counts?.today??0),overdue=Number(counts?.overdue??0);
 if(due>0)await createNotice(executor,{userEmail,kind:'tasks_today',...dailyNoticeText.tasks_today(due),link:'/tasks',day:today,push});
 if(overdue>0)await createNotice(executor,{userEmail,kind:'task_overdue',...dailyNoticeText.task_overdue(overdue),link:'/tasks',day:today,push});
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
