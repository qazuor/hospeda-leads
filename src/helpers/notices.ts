import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB,CrmNoticeKind} from './schema';

/**
 * Spec 111 (§Avisos del CRM): in-CRM notices. `createNotice` respects the user's preferences (a missing key means «on»), the daily
 * notices (`tasks_today`, `task_overdue`) are created lazily on the first load of the Argentine day and are unique per user and day.
 * No email in 111 (D24).
 */

/** Notice kinds, in the order of the Configuración screen. */
export const noticeKinds=['business_replied','task_assigned','tasks_today','task_overdue','sale_decided','request_decided','business_assigned'] as const satisfies readonly CrmNoticeKind[];
/** A notice kind as stored in `crm_notices.kind`. */
export type NoticeKind=(typeof noticeKinds)[number];
/** Text of each event in Configuración → Avisos. */
export const noticeKindLabels:Readonly<Record<NoticeKind,string>>={
 business_replied:'Un negocio te responde',task_assigned:'El admin te asigna una tarea',tasks_today:'Tenés tareas para hoy',task_overdue:'Una tarea se venció',
 sale_decided:'El admin confirma una venta',request_decided:'Te aprueban o rechazan un pedido de negocio',business_assigned:'Te asignan un negocio nuevo',
};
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
 tasks_today:(count:number)=>({title:count===1?'Tenés 1 tarea para hoy':`Tenés ${count} tareas para hoy`,body:'Revisalas en Mis tareas.'}),
 task_overdue:(count:number)=>({title:count===1?'Tenés 1 tarea vencida':`Tenés ${count} tareas vencidas`,body:'Ponete al día o posponelas con un motivo.'}),
} as const;

/** Creates today's `tasks_today` / `task_overdue` notices for the user when there are such tasks and the switch is on (idempotent per day). */
export async function ensureDailyNotices(executor:Executor,{userEmail,today}:{userEmail:string;today:string}):Promise<void> {
 const counts=(await sql<{today:string;overdue:string}>`SELECT count(*) FILTER (WHERE due_date=${today}::date) AS today,count(*) FILTER (WHERE due_date<${today}::date) AS overdue
  FROM crm_tasks WHERE assigned_user_email=${userEmail} AND status='pending' AND deleted_at IS NULL`.execute(executor)).rows[0];
 const due=Number(counts?.today??0),overdue=Number(counts?.overdue??0);
 if(due>0)await createNotice(executor,{userEmail,kind:'tasks_today',...dailyNoticeText.tasks_today(due),link:'/tasks',day:today});
 if(overdue>0)await createNotice(executor,{userEmail,kind:'task_overdue',...dailyNoticeText.task_overdue(overdue),link:'/tasks',day:today});
}

/** Unread notices of the user, newest first (at most `limit`). */
export async function listUnreadNotices(executor:Executor,{userEmail,limit=50}:{userEmail:string;limit?:number}):Promise<Notice[]> {
 const rows=await executor.selectFrom('crmNotices').select(['id','kind','accountId','title','body','link','createdAt','readAt']).where('userEmail','=',userEmail).where('readAt','is',null).orderBy('createdAt','desc').orderBy('id','desc').limit(limit).execute();
 return rows.map(row=>({id:String(row.id),kind:row.kind,accountId:row.accountId==null?null:String(row.accountId),title:row.title,body:row.body,link:row.link,createdAt:row.createdAt,readAt:row.readAt}));
}
