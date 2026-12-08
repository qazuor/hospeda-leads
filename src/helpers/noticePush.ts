import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {isChannelEnabled,loadNoticeChannelPreferences,type NoticeChannelPreferences,type NoticeKind} from './notices';
import {noticeDeliveryAllowed,type DeliveryEnv} from './noticeDelivery';
import {isPushServiceEndpoint} from './pushEndpoint';

/**
 * Spec 115 §5.4: notices as Web Push notifications. A sweep every 30 s claims new notices (FOR UPDATE SKIP LOCKED, safe with two
 * processes), sends one notification per live subscription of the user and marks the notice pushed whatever the outcome: one attempt per
 * notice, because a late notification is useless. Notices older than 10 minutes are never sent, only marked.
 */

/** VAPID keys and contact of the server. */
export type PushConfig={publicKey:string;privateKey:string;subject:string};
/** A subscription as the browser hands it over (`PushSubscription.toJSON()`). */
export type PushTarget={endpoint:string;keys:{p256dh:string;auth:string}};
/** Per-request options of one notification. */
export type PushSendOptions={TTL:number;urgency:'high';topic:string;timeout:number};
/** Sends one notification; rejects with an error carrying `statusCode` when the push service answers non-2xx. Injected in tests. */
export type PushSender=(target:PushTarget,payload:string,options:PushSendOptions)=>Promise<unknown>;
/** What one sweep did. */
export type PushSweepResult={expired:number;claimed:number;sent:number;skipped:number;removed:number;failed:number};

export const NOTICE_PUSH_INTERVAL_MS=30_000;
/** Body characters kept in the notification. */
export const PUSH_BODY_MAX=200;
/** Consecutive failures after which a subscription is dropped. */
export const PUSH_MAX_FAILURES=10;
const CLAIM_BATCH=100;
const DEFAULT_SUBJECT='mailto:notificaciones@hospeda.com.ar';

/** Reads `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (optional); null when a key is missing. */
export function pushConfig({env=process.env}:{env?:DeliveryEnv}={}):PushConfig|null {
 const publicKey=env.VAPID_PUBLIC_KEY?.trim(),privateKey=env.VAPID_PRIVATE_KEY?.trim();
 if(!publicKey||!privateKey)return null;
 return {publicKey,privateKey,subject:env.VAPID_SUBJECT?.trim()||DEFAULT_SUBJECT};
}

/** Push runs only when delivery is allowed on this host (D12) and the VAPID keys are set. */
export const pushDeliveryEnabled=({env=process.env}:{env?:DeliveryEnv}={}):boolean=>noticeDeliveryAllowed({env})&&pushConfig({env})!==null;

/** JSON payload of a notice notification: id, title, body cut to 200 characters, link (relative SPA path or null). */
export function noticePushPayload({id,title,body,link}:{id:string;title:string;body:string;link:string|null}):string {
 const text=[...body];
 return JSON.stringify({id,title,body:text.length>PUSH_BODY_MAX?text.slice(0,PUSH_BODY_MAX-1).join('')+'…':body,link});
}

/** Push service `Topic` of a notice: URL-safe base64 characters, at most 32, so a repeated notification replaces the first one. */
export const noticePushTopic=({id}:{id:string}):string=>`notice-${id}`;

/** 404 / 410 mean the subscription is gone for good; anything else is a failure that counts towards dropping it. */
export function classifyPushError({error}:{error:unknown}):'gone'|'failed' {
 const status=typeof error==='object'&&error!==null&&'statusCode' in error?(error as {statusCode:unknown}).statusCode:null;
 return status===404||status===410?'gone':'failed';
}

let sender:Promise<PushSender>|null=null;
/** The real sender: loads `web-push` once and sets the VAPID details from `config`. */
export function webPushSender({config}:{config:PushConfig}):Promise<PushSender> {
 sender??=(async()=>{
  const {default:webpush}=await import('web-push');
  webpush.setVapidDetails(config.subject,config.publicKey,config.privateKey);
  return (target,payload,options)=>webpush.sendNotification(target,payload,options);
 })();
 return sender;
}

type ClaimedNotice={id:string;userEmail:string;kind:NoticeKind;title:string;body:string;link:string|null};

/**
 * One push sweep (§5.4). Notices older than 10 minutes and still unpushed are marked pushed without sending (process down, or a host
 * without delivery), so the partial index empties again. Delivery marks never bump the live version (migration 087).
 */
export async function runNoticePushSweep({db,send}:{db:Kysely<DB>;send:PushSender}):Promise<PushSweepResult> {
 const result:PushSweepResult={expired:0,claimed:0,sent:0,skipped:0,removed:0,failed:0};
 const expired=await sql`UPDATE crm_notices SET pushed_at=now() WHERE pushed_at IS NULL AND created_at<=now()-interval '10 minutes'`.execute(db);
 result.expired=Number(expired.numAffectedRows??0);
 const pending=await sql`SELECT 1 FROM crm_notices WHERE pushed_at IS NULL AND read_at IS NULL AND created_at>now()-interval '10 minutes' LIMIT 1`.execute(db);
 if(!pending.rows.length)return result;
 // The camel-case plugin also maps the columns returned by raw queries (user_email → userEmail).
 const claimed=(await sql<{id:string;userEmail:string;kind:NoticeKind;title:string;body:string;link:string|null}>`UPDATE crm_notices SET push_claimed_at=now()
  WHERE id IN (SELECT id FROM crm_notices WHERE pushed_at IS NULL AND read_at IS NULL AND created_at>now()-interval '10 minutes'
   AND (push_claimed_at IS NULL OR push_claimed_at<now()-interval '2 minutes') ORDER BY created_at LIMIT ${CLAIM_BATCH} FOR UPDATE SKIP LOCKED)
  RETURNING id,user_email,kind,title,body,link`.execute(db)).rows.map((row):ClaimedNotice=>({id:String(row.id),userEmail:row.userEmail,kind:row.kind,title:row.title,body:row.body,link:row.link}));
 result.claimed=claimed.length;
 const users=new Map<string,{active:boolean;preferences:NoticeChannelPreferences}>();
 for(const notice of claimed){
  let user=users.get(notice.userEmail);
  if(!user){
   const row=await db.selectFrom('users').select('deactivatedAt').where('email','=',notice.userEmail).executeTakeFirst();
   user={active:!!row&&row.deactivatedAt===null,preferences:await loadNoticeChannelPreferences(db,{userEmail:notice.userEmail})};
   users.set(notice.userEmail,user);
  }
  if(user.active&&isChannelEnabled({preferences:user.preferences,channel:'push',key:notice.kind})){
   const targets=await db.selectFrom('crmPushSubscriptions').innerJoin('sessions','sessions.id','crmPushSubscriptions.sessionId')
    .select(['crmPushSubscriptions.id','crmPushSubscriptions.endpoint','crmPushSubscriptions.p256dh','crmPushSubscriptions.auth'])
    .where('crmPushSubscriptions.userEmail','=',notice.userEmail).where('sessions.expiresAt','>',new Date()).execute();
   const payload=noticePushPayload(notice),options:PushSendOptions={TTL:3600,urgency:'high',topic:noticePushTopic(notice),timeout:10_000};
   for(const target of targets){
    // Rows are validated on subscribe; checked again here so a row from anywhere else never makes the server call an unknown host.
    if(!isPushServiceEndpoint({endpoint:target.endpoint})){await db.deleteFrom('crmPushSubscriptions').where('id','=',target.id).execute();result.removed++;continue;}
    try{
     await send({endpoint:target.endpoint,keys:{p256dh:target.p256dh,auth:target.auth}},payload,options);
     await db.updateTable('crmPushSubscriptions').set({lastSuccessAt:new Date(),failureCount:0}).where('id','=',target.id).execute();
     result.sent++;
    }catch(error){
     if(classifyPushError({error})==='gone'){await db.deleteFrom('crmPushSubscriptions').where('id','=',target.id).execute();result.removed++;continue;}
     result.failed++;
     const row=await db.updateTable('crmPushSubscriptions').set(eb=>({failureCount:eb('failureCount','+',1)})).where('id','=',target.id).returning('failureCount').executeTakeFirst();
     if(row&&row.failureCount>=PUSH_MAX_FAILURES){await db.deleteFrom('crmPushSubscriptions').where('id','=',target.id).execute();result.removed++;}
    }
   }
  }else result.skipped++;
  await db.updateTable('crmNotices').set({pushedAt:new Date()}).where('id','=',notice.id).execute();
 }
 return result;
}

/**
 * Runs the push sweep every 30 s while delivery is allowed and VAPID is configured; a tick still running skips the next one.
 * Returns the stop function for the shutdown.
 */
export function scheduleNoticePushSweep({db,intervalMs=NOTICE_PUSH_INTERVAL_MS,log=console.log}:{db:Kysely<DB>;intervalMs?:number;log?:(message:string)=>void}):()=>void {
 let running=false;
 const run=async()=>{
  const config=pushConfig();
  if(running||!config||!noticeDeliveryAllowed())return;
  running=true;
  try{
   const r=await runNoticePushSweep({db,send:await webPushSender({config})});
   if(r.sent||r.removed||r.failed)log(`Notice push sweep: ${r.sent} sent, ${r.removed} subscriptions removed, ${r.failed} failed`);
  }catch(error){log(`Notice push sweep failed: ${error instanceof Error?error.message:String(error)}`);}
  finally{running=false;}
 };
 const timer=setInterval(()=>void run(),intervalMs);timer.unref?.();
 return ()=>clearInterval(timer);
}
