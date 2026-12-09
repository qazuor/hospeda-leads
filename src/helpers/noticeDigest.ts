import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {plural} from '../content/vocabulary';
import {EMAIL_NOTICE_KEYS,ensureDailyNotices,isChannelEnabled,loadNoticeChannelPreferences} from './notices';
import {NOTICE_EMAIL_INTERVAL_MS,brevoNoticeSender,crmUrl,expireNoticeEmails,layoutEmail,loadEmailSender,noticeEmailConfig,runNoticeEmailSweep,type EmailContent,type NoticeEmailSender} from './noticeEmail';
import {localDateTime,localDay} from './workDates';
import {noticeDeliveryAllowed,type DeliveryEnv} from './noticeDelivery';

/**
 * Spec 115 §5.6: the 08:00 process. Between 08:00 and 11:59 Argentina, once per day and process, for every active user with tasks due
 * (today or overdue) or unread notices: create today's daily notices with push on (D11), then mail the summary when `daily_summary` is on.
 * `crm_notice_digests` (claimed before sending) keeps it to one summary per user and day across processes; a failed one is not retried.
 */

/** Items listed per section. */
export const DIGEST_SECTION_MAX=20;
const MORNING_FROM_HOUR=8,MORNING_UNTIL_HOUR=12;

/** A task line of the summary. */
export type DigestTask={title:string;accountName:string|null;dueDate?:string};
/** What the summary lists. */
export type DigestInput={todayCount:number;today:readonly DigestTask[];overdue:readonly DigestTask[];notices:readonly {title:string}[]};

const escapeHtml=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const shortDate=(day:string)=>`${day.slice(8,10)}/${day.slice(5,7)}`;
const taskLine=(task:DigestTask)=>[task.title,task.accountName,task.dueDate?`vencía el ${shortDate(task.dueDate)}`:null].filter(Boolean).join(' · ');

/** True between 08:00 and 11:59 Argentina: a later summary is useless. */
export function inMorningWindow({now}:{now:Date}):boolean {
 const hour=Number(localDateTime(now).slice(11,13));
 return hour>=MORNING_FROM_HOUR&&hour<MORNING_UNTIL_HOUR;
}

/** The summary email; null when there is nothing to list. Empty sections are left out. */
export function digestEmailContent({input,appUrl}:{input:DigestInput;appUrl:string}):EmailContent|null {
 const sections=([['Para hoy',input.today],['Vencidas',input.overdue],['Avisos sin leer',input.notices.map(notice=>({title:notice.title,accountName:null}))]] as const)
  .filter(([,items])=>items.length>0);
 if(!sections.length)return null;
 const subject=input.todayCount>0?`Tu día en Hospeda: ${plural(input.todayCount,'tarea','tareas')} para hoy`:'Tu día en Hospeda';
 const open=crmUrl({appUrl,path:'/'});
 const bodyHtml=sections.map(([title,items])=>`<h3>${escapeHtml(title)}</h3><ul>${items.map(item=>`<li>${escapeHtml(taskLine(item))}</li>`).join('')}</ul>`).join('')+`<p><a href="${escapeHtml(open)}">Abrir el CRM</a></p>`;
 const bodyText=sections.map(([title,items])=>[title,...items.map(item=>`- ${taskLine(item)}`)].join('\n')).join('\n\n')+`\n\nAbrir el CRM: ${open}`;
 return layoutEmail({subject,bodyHtml,bodyText,appUrl});
}

/** What one morning run did. */
export type MorningResult={users:number;sent:number;failed:number;skipped:number;errors:number};

/**
 * One morning pass over every active user (§5.6). Users go one at a time, one email at a time (Brevo rate limit). An error with one user is
 * logged and counted in `errors` and the pass goes on with the rest; `shouldStop` (shutdown) ends it between users.
 */
export async function runMorningNotices({db,send,appUrl,now=new Date(),log=console.log,shouldStop=()=>false}:{db:Kysely<DB>;send:NoticeEmailSender|null;appUrl:string;now?:Date;log?:(message:string)=>void;shouldStop?:()=>boolean}):Promise<MorningResult> {
 const today=localDay(now),result:MorningResult={users:0,sent:0,failed:0,skipped:0,errors:0};
 const users=(await sql<{email:string}>`SELECT u.email FROM users u WHERE u.deactivated_at IS NULL AND (
   EXISTS(SELECT 1 FROM crm_tasks t WHERE t.assigned_user_email=u.email AND t.status='pending' AND t.deleted_at IS NULL AND t.due_date<=${today}::date)
   OR EXISTS(SELECT 1 FROM crm_notices n WHERE n.user_email=u.email AND n.read_at IS NULL)) ORDER BY u.email`.execute(db)).rows;
 for(const {email} of users){
  if(shouldStop()){result.errors++;break;}
  result.users++;
  try{await morningForUser({db,send,appUrl,today,email,result});}
  catch(error){result.errors++;log(`Morning summary for one user failed: ${error instanceof Error?error.message:String(error)}`);}
 }
 return result;
}

/** The morning work of one user: daily notices with push, then the summary when it is on and there is something to list. */
async function morningForUser({db,send,appUrl,today,email,result}:{db:Kysely<DB>;send:NoticeEmailSender|null;appUrl:string;today:string;email:string;result:MorningResult}):Promise<void> {
  await ensureDailyNotices(db,{userEmail:email,today,push:true});
  const preferences=await loadNoticeChannelPreferences(db,{userEmail:email});
  if(!send||!isChannelEnabled({preferences,channel:'email',key:'daily_summary'})){result.skipped++;return;}
  const tasks=(base:'today'|'overdue')=>{
   let query=db.selectFrom('crmTasks').leftJoin('crmAccounts','crmAccounts.id','crmTasks.accountId')
    .select(['crmTasks.title','crmAccounts.nombre as accountName',sql<string>`crm_tasks.due_date::text`.as('dueDate')])
    .where('crmTasks.assignedUserEmail','=',email).where('crmTasks.status','=','pending').where('crmTasks.deletedAt','is',null);
   query=base==='today'?query.where(sql<boolean>`crm_tasks.due_date=${today}::date`):query.where(sql<boolean>`crm_tasks.due_date<${today}::date`);
   return query.orderBy('crmTasks.dueDate',base==='today'?'asc':'desc').orderBy('crmTasks.id').limit(DIGEST_SECTION_MAX).execute();
  };
  const mailedKinds=EMAIL_NOTICE_KEYS.filter((key):key is Exclude<typeof key,'daily_summary'>=>key!=='daily_summary'&&isChannelEnabled({preferences,channel:'email',key}));
  const [todayTasks,overdueTasks,notices,count]=await Promise.all([
   tasks('today'),tasks('overdue'),
   mailedKinds.length?db.selectFrom('crmNotices').select('title').where('userEmail','=',email).where('readAt','is',null).where('kind','in',mailedKinds).orderBy('createdAt','desc').orderBy('id','desc').limit(DIGEST_SECTION_MAX).execute():Promise.resolve([]),
   sql<{n:string}>`SELECT count(*) AS n FROM crm_tasks WHERE assigned_user_email=${email} AND status='pending' AND deleted_at IS NULL AND due_date=${today}::date`.execute(db),
  ]);
  const content=digestEmailContent({appUrl,input:{todayCount:Number(count.rows[0]?.n??0),today:todayTasks.map(task=>({title:task.title,accountName:task.accountName})),
   overdue:overdueTasks.map(task=>({title:task.title,accountName:task.accountName,dueDate:task.dueDate})),notices}});
  if(!content){result.skipped++;return;}
  const claimed=await sql`INSERT INTO crm_notice_digests(user_email,day) VALUES(${email},${today}::date) ON CONFLICT DO NOTHING RETURNING day`.execute(db);
  if(!claimed.rows.length){result.skipped++;return;}
  const status=await send({to:email,...content});
  if(status==='sent'){await sql`UPDATE crm_notice_digests SET sent_at=now() WHERE user_email=${email} AND day=${today}::date`.execute(db);result.sent++;}
  else{await sql`UPDATE crm_notice_digests SET failed_at=now() WHERE user_email=${email} AND day=${today}::date`.execute(db);result.failed++;}
}

/**
 * Every 5 minutes: email housekeeping always (so pending rows do not pile up where email is off); with email configured (D12, Brevo key,
 * public URL) the email sweep, then the 08:00 process inside its window, once per Argentina day and process (set only after a pass without
 * errors; the digest rows keep a retry from mailing twice). Each step has its own error handling, so a failing sweep does not skip the
 * morning pass. Without email, the 08:00 process still creates the daily notices with push when delivery is allowed. Stop tells a running
 * tick to stop (unsent claims are released) and waits for it.
 */
export function scheduleNoticeEmailSweep({db,intervalMs=NOTICE_EMAIL_INTERVAL_MS,log=console.log,env=process.env,now=()=>new Date(),fetcher,
 sweep=runNoticeEmailSweep,morning=runMorningNotices,expire=expireNoticeEmails,sender=loadEmailSender}:{
 db:Kysely<DB>;intervalMs?:number;log?:(message:string)=>void;env?:DeliveryEnv;now?:()=>Date;fetcher?:typeof fetch;
 sweep?:typeof runNoticeEmailSweep;morning?:typeof runMorningNotices;expire?:typeof expireNoticeEmails;sender?:typeof loadEmailSender;
}):()=>Promise<void> {
 let current:Promise<void>|null=null,morningDoneFor:string|null=null,stopping=false;
 const shouldStop=()=>stopping;
 const report=(step:string)=>(error:unknown)=>{log(`${step} failed: ${error instanceof Error?error.message:String(error)}`);};
 const run=async()=>{
  const config=noticeEmailConfig({env});
  let send:NoticeEmailSender|null=null;
  if(config){
   await (async()=>{
    send=brevoNoticeSender({apiKey:config.apiKey,sender:await sender({db}),fetcher});
    const r=await sweep({db,send,appUrl:config.appUrl,log,shouldStop});
    if(r.sent||r.failed||r.retried)log(`Notice email sweep: ${r.sent} sent, ${r.retried} to retry, ${r.failed} failed`);
   })().catch(report('Notice email sweep'));
  }else await expire({db,log}).catch(report('Notice email housekeeping'));
  const at=now(),day=localDay(at);
  if(!stopping&&noticeDeliveryAllowed({env})&&morningDoneFor!==day&&inMorningWindow({now:at})){
   await (async()=>{
    const m=await morning({db,send,appUrl:config?.appUrl??'',now:at,log,shouldStop});
    if(!m.errors)morningDoneFor=day;
    if(m.sent||m.failed||m.errors)log(`Morning summary: ${m.sent} sent, ${m.failed} failed, ${m.errors} errors`);
   })().catch(report('Morning summary'));
  }
 };
 const tick=()=>{
  if(current)return current;
  current=run().catch((error:unknown)=>{log(`Notice email sweep failed: ${error instanceof Error?error.message:String(error)}`);}).finally(()=>{current=null;});
  return current;
 };
 const timer=setInterval(()=>void tick(),intervalMs);timer.unref?.();
 return async()=>{stopping=true;clearInterval(timer);await current;};
}
