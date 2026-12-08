import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {buildHospedaEmailHtml,buildHospedaEmailText} from './hospedaEmailLayout';
import {isChannelEnabled,isEmailNoticeKey,loadNoticeChannelPreferences,type NoticeChannelPreferences,type NoticeKind} from './notices';
import {noticeDeliveryAllowed,type DeliveryEnv} from './noticeDelivery';

/**
 * Spec 115 §5.5: the fallback email of a notice still unread 2 hours after it was created (08:00 at night). A sweep every 5 minutes claims
 * due notices (FOR UPDATE SKIP LOCKED), sends them through Brevo and never resends an uncertain outcome (AGENTS.md).
 */

/** Outcome of one Brevo send. */
export type NoticeEmailStatus='sent'|'retryable'|'uncertain'|'failed';
/** Sender of the CRM emails, from `app_settings`. */
export type EmailSender={name:string;email:string;replyTo:string};
/** A rendered email. */
export type EmailContent={subject:string;html:string;text:string};
/** Sends one email; injected in tests. */
export type NoticeEmailSender=(input:{to:string}&EmailContent)=>Promise<NoticeEmailStatus>;
/** What one email sweep did. */
export type EmailSweepResult={abandoned:number;expired:number;claimed:number;sent:number;skipped:number;retried:number;failed:number};

export const NOTICE_EMAIL_INTERVAL_MS=5*60*1000;
export const NOTICE_EMAIL_TIMEOUT_MS=15_000;
/** Owner decision (spec 115 §9 T-011): an email whose due time is older than this is never sent, so enabling delivery sends no backlog. */
export const NOTICE_EMAIL_MAX_AGE_HOURS=96;
export const NOTICE_EMAIL_MAX_ATTEMPTS=3;
const CLAIM_BATCH=50;
const BREVO_URL='https://api.brevo.com/v3/smtp/email';
/** Network errors that prove the request never left: safe to retry. */
const NOT_SENT_CODES=new Set(['ENOTFOUND','EAI_AGAIN','ECONNREFUSED','ENETUNREACH']);

/** Classifies a Brevo HTTP status: 2xx sent, 429/503 retryable, other 5xx uncertain, any other status failed. */
export function classifyBrevoStatus({status}:{status:number}):NoticeEmailStatus {
 if(status>=200&&status<300)return 'sent';
 if(status===429||status===503)return 'retryable';
 return status>=500?'uncertain':'failed';
}

/** Classifies a thrown `fetch` error: only a cause code that proves nothing was sent is retryable; timeouts and resets are uncertain. */
export function classifyFetchError({error}:{error:unknown}):NoticeEmailStatus {
 const cause=typeof error==='object'&&error!==null&&'cause' in error?(error as {cause:unknown}).cause:null;
 const code=typeof cause==='object'&&cause!==null&&'code' in cause?String((cause as {code:unknown}).code):null;
 return code&&NOT_SENT_CODES.has(code)?'retryable':'uncertain';
}

/** Reads the sender from `app_settings` with the same defaults as the other CRM emails. */
export async function loadEmailSender({db}:{db:Kysely<DB>}):Promise<EmailSender> {
 const rows=await db.selectFrom('appSettings').select(['key','value']).where('key','in',['brevo_sender_name','brevo_sender_email','brevo_reply_to_email']).execute();
 const config=Object.fromEntries(rows.map(row=>[row.key,row.value]));
 return {name:config.brevo_sender_name||'Hospeda',email:config.brevo_sender_email||'notificaciones@hospeda.com.ar',replyTo:config.brevo_reply_to_email||'contacto@hospeda.com.ar'};
}

/** The real sender: one POST to Brevo with a 15 s timeout, classified. `fetcher` is injectable for tests. */
export function brevoNoticeSender({apiKey,sender,fetcher=globalThis.fetch}:{apiKey:string;sender:EmailSender;fetcher?:typeof fetch}):NoticeEmailSender {
 return async({to,subject,html,text})=>{
  try{
   const response=await fetcher(BREVO_URL,{method:'POST',signal:AbortSignal.timeout(NOTICE_EMAIL_TIMEOUT_MS),headers:{'api-key':apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({sender:{name:sender.name,email:sender.email},to:[{email:to}],replyTo:{email:sender.replyTo},subject,htmlContent:html,textContent:text})});
   const status=classifyBrevoStatus({status:response.status});
   // Release the connection; a failure here must not change the outcome already decided by the status.
   await response.body?.cancel().catch(()=>{});
   return status;
  }catch(error){return classifyFetchError({error});}
 };
}

const escapeHtml=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
/** Absolute CRM URL for a relative SPA path (or the home page). */
export const crmUrl=({appUrl,path}:{appUrl:string;path:string|null}):string=>appUrl.replace(/\/$/,'')+(path&&path.startsWith('/')?path:'/');
const button=(href:string,label:string)=>`<p><a href="${escapeHtml(href)}">${escapeHtml(label)}</a></p>`;

/** Wraps a body in the Hospeda email layout (HTML and text). */
export function layoutEmail({subject,bodyHtml,bodyText,appUrl}:{subject:string;bodyHtml:string;bodyText:string;appUrl:string}):EmailContent {
 return {subject,html:buildHospedaEmailHtml({bodyHtml,senderName:'Hospeda CRM',subject,logoUrl:appUrl.replace(/\/$/,'')+'/hospeda-logo.jpg'}),text:buildHospedaEmailText({bodyText,senderName:'Hospeda CRM'})};
}

/** Email of one notice: subject = title, the body, «Abrir en el CRM» and the footer pointing to Configuración → Avisos. */
export function noticeEmailContent({notice,appUrl}:{notice:{title:string;body:string;link:string|null};appUrl:string}):EmailContent {
 const open=crmUrl({appUrl,path:notice.link}),settings=crmUrl({appUrl,path:'/settings'});
 const footer='Te llegó porque no lo viste en 2 horas. Elegí qué te llega por mail en Configuración → Avisos';
 const bodyHtml=[notice.body.trim()?`<p>${escapeHtml(notice.body.trim())}</p>`:'',button(open,'Abrir en el CRM'),`<hr><p>${escapeHtml(footer)}: <a href="${escapeHtml(settings)}">${escapeHtml(settings)}</a></p>`].join('');
 const bodyText=[notice.body.trim(),`Abrir en el CRM: ${open}`,'',`${footer}: ${settings}`].filter((line,index)=>index>0||line).join('\n');
 return layoutEmail({subject:notice.title,bodyHtml,bodyText,appUrl});
}

/**
 * Housekeeping on every tick, even where email is off: a claim older than 10 minutes without `emailed_at` (process died between send and
 * mark) is uncertain → failed, never re-claimed; emails due more than 96 hours ago, or of notices already read, will not be sent. Delivery
 * marks never bump the live version (migration 087).
 */
export async function expireNoticeEmails({db,log=console.log}:{db:Kysely<DB>;log?:(message:string)=>void}):Promise<{abandoned:number;expired:number}> {
 const abandoned=Number((await sql`UPDATE crm_notices SET email_failed_at=now() WHERE email_due_at IS NOT NULL AND email_claimed_at<now()-interval '10 minutes' AND emailed_at IS NULL AND email_failed_at IS NULL`.execute(db)).numAffectedRows??0);
 if(abandoned)log(`Notice email sweep: ${abandoned} abandoned claims marked failed without resending`);
 const expired=Number((await sql`UPDATE crm_notices SET email_failed_at=now() WHERE emailed_at IS NULL AND email_failed_at IS NULL AND email_claimed_at IS NULL AND email_due_at IS NOT NULL
  AND (email_due_at<now()-make_interval(hours=>${NOTICE_EMAIL_MAX_AGE_HOURS}::int) OR (read_at IS NOT NULL AND email_due_at<=now()))`.execute(db)).numAffectedRows??0);
 return {abandoned,expired};
}

type ClaimedNotice={id:string;userEmail:string;kind:NoticeKind;title:string;body:string;link:string|null;emailAttempts:number;emailDueAt:Date};
const release=(db:Kysely<DB>,ids:readonly string[])=>ids.length?db.updateTable('crmNotices').set({emailClaimedAt:null}).where('id','in',ids).where('emailedAt','is',null).where('emailFailedAt','is',null).execute():Promise.resolve();

/**
 * One email sweep (§5.5). Each notice is re-claimed right before its send with a conditional UPDATE: one read, sent or failed since the
 * batch claim is skipped, and the 10-minute abandon window counts from that send. A notice that throws before its send, and every notice
 * left when `shouldStop` turns true (shutdown), gets its claim released: it was never sent, so the next sweep may send it.
 */
export async function runNoticeEmailSweep({db,send,appUrl,log=console.log,shouldStop=()=>false}:{db:Kysely<DB>;send:NoticeEmailSender;appUrl:string;log?:(message:string)=>void;shouldStop?:()=>boolean}):Promise<EmailSweepResult> {
 const {abandoned,expired}=await expireNoticeEmails({db,log});
 const result:EmailSweepResult={abandoned,expired,claimed:0,sent:0,skipped:0,retried:0,failed:0};
 // The camel-case plugin also maps the columns returned by raw queries.
 const claimed=(await sql<ClaimedNotice>`UPDATE crm_notices SET email_claimed_at=now()
  WHERE id IN (SELECT id FROM crm_notices WHERE email_due_at<=now() AND email_due_at>=now()-make_interval(hours=>${NOTICE_EMAIL_MAX_AGE_HOURS}::int)
   AND emailed_at IS NULL AND email_failed_at IS NULL AND email_claimed_at IS NULL AND read_at IS NULL AND email_attempts<${NOTICE_EMAIL_MAX_ATTEMPTS}::int
   ORDER BY email_due_at LIMIT ${CLAIM_BATCH}::int FOR UPDATE SKIP LOCKED)
  RETURNING id,user_email,kind,title,body,link,email_attempts,email_due_at`.execute(db)).rows.map(row=>({...row,id:String(row.id)}))
  // RETURNING does not keep the subquery's ORDER BY: send the oldest due first.
  .sort((a,b)=>new Date(a.emailDueAt).getTime()-new Date(b.emailDueAt).getTime()||Number(a.id)-Number(b.id));
 result.claimed=claimed.length;
 const users=new Map<string,{active:boolean;preferences:NoticeChannelPreferences}>();
 for(const [index,notice] of claimed.entries()){
  if(shouldStop()){await release(db,claimed.slice(index).map(row=>row.id));break;}
  let sendStarted=false;
  try{
   let user=users.get(notice.userEmail);
   if(!user){
    const row=await db.selectFrom('users').select('deactivatedAt').where('email','=',notice.userEmail).executeTakeFirst();
    user={active:!!row&&row.deactivatedAt===null,preferences:await loadNoticeChannelPreferences(db,{userEmail:notice.userEmail})};
    users.set(notice.userEmail,user);
   }
   const wanted=user.active&&isEmailNoticeKey(notice.kind)&&isChannelEnabled({preferences:user.preferences,channel:'email',key:notice.kind});
   if(!wanted){await db.updateTable('crmNotices').set({emailFailedAt:new Date(),emailClaimedAt:null}).where('id','=',notice.id).execute();result.skipped++;continue;}
   // Re-claim right before sending (§5.5 step 5): no row back means it was read, sent or failed meanwhile.
   const live=await sql`UPDATE crm_notices SET email_claimed_at=now() WHERE id=${notice.id} AND read_at IS NULL AND emailed_at IS NULL AND email_failed_at IS NULL RETURNING id`.execute(db);
   if(!live.rows.length){
    await db.updateTable('crmNotices').set({emailFailedAt:new Date(),emailClaimedAt:null}).where('id','=',notice.id).where('emailedAt','is',null).where('emailFailedAt','is',null).execute();
    result.skipped++;continue;
   }
   sendStarted=true;
   const status=await send({to:notice.userEmail,...noticeEmailContent({notice,appUrl})});
   if(status==='sent'){await db.updateTable('crmNotices').set({emailedAt:new Date()}).where('id','=',notice.id).execute();result.sent++;continue;}
   if(status==='retryable'&&notice.emailAttempts+1<NOTICE_EMAIL_MAX_ATTEMPTS){
    await db.updateTable('crmNotices').set({emailAttempts:notice.emailAttempts+1,emailClaimedAt:null}).where('id','=',notice.id).execute();result.retried++;continue;
   }
   await db.updateTable('crmNotices').set({emailFailedAt:new Date(),emailClaimedAt:null,...(status==='retryable'?{emailAttempts:notice.emailAttempts+1}:{})}).where('id','=',notice.id).execute();
   result.failed++;
   log(`Notice email ${notice.id}: ${status}, not resent`);
  }catch(error){
   // Before the send nothing went out: release the claim. After it the outcome is uncertain: the claim stays and expires as failed.
   if(!sendStarted)await release(db,[notice.id]).catch(()=>{});
   log(`Notice email ${notice.id} ${sendStarted?'failed after sending (not resent)':'skipped this time'}: ${error instanceof Error?error.message:String(error)}`);
  }
 }
 return result;
}

/** Email delivery needs D12 plus a Brevo key and the public URL. */
export function noticeEmailConfig({env=process.env}:{env?:DeliveryEnv}={}):{apiKey:string;appUrl:string}|null {
 const apiKey=env.BREVO_API_KEY?.trim(),appUrl=env.PUBLIC_APP_URL?.trim();
 return apiKey&&appUrl&&noticeDeliveryAllowed({env})?{apiKey,appUrl}:null;
}
