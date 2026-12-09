import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {post as mutateNotices} from '../src/endpoints/notices';
import {config as pushConfigGET,subscribe,unsubscribe} from '../src/endpoints/push';
import type {PushConfigOutput} from '../src/endpoints/push.schema';
import {handle as logout} from '../src/endpoints/auth/logout_POST';
import {createNotice} from '../src/helpers/notices';
import {runNoticePushSweep,type PushSender,type PushTarget} from '../src/helpers/noticePush';
import {setServerSession} from '../src/helpers/getSetServerSession';
import {runNoticeEmailSweep,type NoticeEmailSender,type NoticeEmailStatus} from '../src/helpers/noticeEmail';
import {runMorningNotices} from '../src/helpers/noticeDigest';
import {localDay} from '../src/helpers/workDates';
import {addDaysTo} from '../src/helpers/businessWorkflow';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError,type TestUser} from './spec111TestKit';

/**
 * Spec 115 §7.2 (phase 2, push): the sweep with an injected sender, the /_api/push endpoints, session cascade and live version.
 * Phase 3 adds the fallback email and the 08:00 summary with an injected sender.
 */
const keys={p256dh:'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',auth:'tBHItJI5svbpez7KI4CCXg'};
const endpointOf=(name:string)=>`https://fcm.googleapis.com/fcm/send/${stamp}-${name}`;
const subscribeAs=(user:TestUser,name:string)=>call<{ok:true}&ApiError>(subscribe,{user,path:'/_api/push/subscribe',body:{endpoint:endpointOf(name),keys,userAgent:'test'}});
const owner=async(name:string)=>(await db.selectFrom('crmPushSubscriptions').select(['userEmail','sessionId']).where('endpoint','=',endpointOf(name)).executeTakeFirst())??null;

/** Fake push service: records every call; `gone` endpoints answer 410, `broken` ones 500. */
const sent:{endpoint:string;payload:{id:string;title:string;body:string;link:string|null};topic:string}[]=[];
const gone=new Set<string>(),broken=new Set<string>();
const send:PushSender=async(target:PushTarget,payload,options)=>{
 sent.push({endpoint:target.endpoint,payload:JSON.parse(payload),topic:options.topic});
 if(gone.has(target.endpoint))throw Object.assign(new Error('Received unexpected response code'),{statusCode:410});
 if(broken.has(target.endpoint))throw Object.assign(new Error('Received unexpected response code'),{statusCode:500});
};
const sentFor=(id:string)=>sent.filter(entry=>entry.payload.id===id);
const pushedAt=async(id:string)=>(await db.selectFrom('crmNotices').select('pushedAt').where('id','=',id).executeTakeFirstOrThrow()).pushedAt;
/** Another browser of the same user: its own session row and cookie. */
const device=async(user:TestUser,name:string):Promise<TestUser>=>{
 const id=`${stamp}-${name}`;
 await db.insertInto('sessions').values({id,userId:user.id,expiresAt:new Date(Date.now()+3600000)}).execute();
 const response=new Response();await setServerSession(response,{id,createdAt:Date.now(),lastAccessed:Date.now()});
 return {...user,cookie:response.headers.get('set-cookie')!.split(';')[0]!};
};
const failures=async(name:string)=>(await db.selectFrom('crmPushSubscriptions').select('failureCount').where('endpoint','=',endpointOf(name)).executeTakeFirstOrThrow()).failureCount;
const liveWork=async()=>(await db.selectFrom('appSettings').select('value').where('key','=','crm_live_version:work').executeTakeFirstOrThrow()).value;

try{
 const seller=await makeUser({role:'user',tag:'nd-seller'}),other=await makeUser({role:'user',tag:'nd-other'});
 const retired=await makeUser({role:'user',tag:'nd-retired'}),stale=await makeUser({role:'user',tag:'nd-stale'});
 const account=await makeAccount({assignedUserEmail:seller.email});
 const notice=async(user:TestUser,title:string,kind:'sale_decided'|'task_assigned'='sale_decided')=>{const id=await createNotice(db,{userEmail:user.email,kind,accountId:account,title,body:'Detalle',link:`/accounts/${account}`});assert.ok(id);return id;};
 // Notices left by earlier scripts must not interfere with the counts below.
 await runNoticePushSweep({db,send});sent.length=0;

 // 9. Endpoints: config off without NOTICE_DELIVERY_ENABLED; subscribe needs a session and moves the endpoint to the current user.
 assert.deepEqual(expectStatus(await call<PushConfigOutput&ApiError>(pushConfigGET,{user:seller,path:'/_api/push/config'}),200,'config'),{enabled:false,publicKey:null});
 const anonymous:TestUser={...seller,cookie:''};
 assert.equal((await subscribeAs(anonymous,'anon')).status,401,'subscribe needs a session');
 assert.equal((await call(subscribe,{user:seller,path:'/_api/push/subscribe',body:{endpoint:'https://10.0.0.5/internal',keys}})).status,400,'unknown push hosts are rejected (SSRF)');
 const laptop=await device(seller,'nd-seller-laptop'),sharedBrowser=await device(seller,'nd-seller-shared');
 expectStatus(await subscribeAs(seller,'phone'),200,'subscribe phone');
 expectStatus(await subscribeAs(laptop,'laptop'),200,'subscribe laptop');
 expectStatus(await subscribeAs(other,'shared'),200,'subscribe shared');
 expectStatus(await subscribeAs(sharedBrowser,'shared'),200,'shared moves to seller');
 assert.deepEqual(await owner('shared'),{userEmail:seller.email,sessionId:`${stamp}-nd-seller-shared`},'the last user who turned it on owns the device');
 expectStatus(await subscribeAs(other,'shared'),200,'shared back to other');
 expectStatus(await call(unsubscribe,{user:seller,path:'/_api/push/unsubscribe',body:{endpoint:endpointOf('shared')}}),200,'foreign unsubscribe');
 assert.equal((await owner('shared'))?.userEmail,other.email,'unsubscribing someone else\'s device deletes nothing');
 expectStatus(await subscribeAs(sharedBrowser,'temp'),200,'subscribe temp');
 expectStatus(await call(unsubscribe,{user:sharedBrowser,path:'/_api/push/unsubscribe',body:{endpoint:endpointOf('temp')}}),200,'own unsubscribe');
 assert.equal(await owner('temp'),null,'unsubscribing your own device deletes it');
 expectStatus(await subscribeAs(laptop,'laptop'),200,'resubscribe is idempotent');
 // A browser has one subscription per session: a new endpoint replaces the old one.
 expectStatus(await subscribeAs(laptop,'laptop-new'),200,'new endpoint');
 assert.equal(await owner('laptop'),null,'the old endpoint of the same session is dropped');
 expectStatus(await subscribeAs(laptop,'laptop'),200,'back to laptop');
 assert.equal(await owner('laptop-new'),null);
 assert.equal(Number((await db.selectFrom('crmPushSubscriptions').select(eb=>eb.fn.countAll().as('n')).where('userEmail','=',seller.email).executeTakeFirstOrThrow()).n),2);

 // 1 + 3 + 7b. A new notice goes to every live device; a 410 drops that subscription; delivery marks keep the live version.
 gone.add(endpointOf('laptop'));
 const first=await notice(seller,'Venta confirmada');
 const beforeSweep=await liveWork();
 const result=await runNoticePushSweep({db,send});
 assert.equal(await liveWork(),beforeSweep,'a sweep that only marks deliveries keeps the live version');
 assert.deepEqual(sentFor(first).map(entry=>entry.endpoint).sort(),[endpointOf('laptop'),endpointOf('phone')]);
 assert.deepEqual(sentFor(first)[0]?.payload,{id:first,title:'Venta confirmada',body:'Detalle',link:`/accounts/${account}`});
 assert.equal(sentFor(first)[0]?.topic,`notice-${first}`);
 assert.ok(await pushedAt(first),'pushed_at marked');
 assert.equal(await owner('laptop'),null,'410 deletes the subscription');
 assert.ok(result.sent>=1&&result.removed>=1);
 const afterFirst=sent.length;
 await runNoticePushSweep({db,send});
 assert.equal(sent.length,afterFirst,'a second sweep sends nothing');
 assert.equal(await liveWork(),beforeSweep,'a sweep with nothing pending keeps the live version');

 // Failures count and reset on success.
 broken.add(endpointOf('phone'));
 await notice(seller,'Falla');await runNoticePushSweep({db,send});
 assert.equal(await failures('phone'),1);
 expectStatus(await subscribeAs(seller,'phone'),200,'resubscribe on app load');
 assert.equal(await failures('phone'),1,'reloading the app does not reset the failure count');
 broken.delete(endpointOf('phone'));
 await notice(seller,'Anda');await runNoticePushSweep({db,send});
 const phone=await db.selectFrom('crmPushSubscriptions').select(['failureCount','lastSuccessAt']).where('endpoint','=',endpointOf('phone')).executeTakeFirstOrThrow();
 assert.equal(phone.failureCount,0);assert.ok(phone.lastSuccessAt);

 // 2. Push off for the kind: not sent, still marked.
 expectStatus(await call(mutateNotices,{user:other,path:'/_api/notices',body:{action:'channel_preferences',channel:'push',preferences:{task_assigned:false}}}),200,'push off');
 const silent=await notice(other,'Tarea','task_assigned');
 await runNoticePushSweep({db,send});
 assert.equal(sentFor(silent).length,0,'push off for the kind');assert.ok(await pushedAt(silent));
 const loud=await notice(other,'Venta');await runNoticePushSweep({db,send});
 assert.equal(sentFor(loud).length,1,'other kinds still go out');

 // Read before the sweep: not sent. 4. Older than 10 minutes: never sent, only marked.
 const read=await notice(seller,'Leído');
 await db.updateTable('crmNotices').set({readAt:new Date()}).where('id','=',read).execute();
 const old=await notice(seller,'Viejo');
 await db.updateTable('crmNotices').set({createdAt:sql`now()-interval '11 minutes'`}).where('id','=',old).execute();
 await runNoticePushSweep({db,send});
 assert.equal(sentFor(read).length,0,'read notices are not pushed');
 assert.equal(sentFor(old).length,0,'old notices are not pushed');assert.ok(await pushedAt(old),'old notices are marked');

 // Deactivated user and expired session: nothing sent.
 expectStatus(await subscribeAs(retired,'retired'),200,'retired subscribe');
 await db.updateTable('users').set({deactivatedAt:new Date()}).where('email','=',retired.email).execute();
 const retiredNotice=await notice(retired,'No llega');
 expectStatus(await subscribeAs(stale,'stale'),200,'stale subscribe');
 await db.updateTable('sessions').set({expiresAt:new Date(Date.now()-1000)}).where('id','=',`${stamp}-nd-stale`).execute();
 const staleNotice=await notice(stale,'Sesión vencida');
 await runNoticePushSweep({db,send});
 assert.equal(sentFor(retiredNotice).length,0,'deactivated users get nothing');assert.ok(await pushedAt(retiredNotice));
 assert.equal(sentFor(staleNotice).length,0,'expired sessions get nothing');

 // 7. Two sweeps at once: each notice once per device.
 const burst=await Promise.all([1,2,3].map(n=>notice(seller,`Ráfaga ${n}`)));
 await Promise.all([runNoticePushSweep({db,send}),runNoticePushSweep({db,send})]);
 for(const id of burst)assert.equal(sentFor(id).length,1,`notice ${id} sent once`);

 // A row with an unknown host (not through the endpoint) is dropped instead of called.
 await db.insertInto('crmPushSubscriptions').values({userEmail:other.email,sessionId:`${stamp}-nd-other`,endpoint:`https://10.0.0.5/${stamp}`,p256dh:keys.p256dh,auth:keys.auth}).execute();
 const guarded=await notice(other,'Guardia');await runNoticePushSweep({db,send});
 assert.ok(!sent.some(entry=>entry.endpoint===`https://10.0.0.5/${stamp}`),'never calls an unknown host');
 assert.equal((await db.selectFrom('crmPushSubscriptions').select('id').where('endpoint','=',`https://10.0.0.5/${stamp}`).executeTakeFirst()),undefined,'and drops that row');
 assert.equal(sentFor(guarded).length,1,'the valid device still gets it');

 // Ten consecutive failures drop the subscription.
 const flaky=await device(seller,'nd-seller-flaky');
 expectStatus(await subscribeAs(flaky,'flaky'),200,'subscribe flaky');
 await db.updateTable('crmPushSubscriptions').set({failureCount:9}).where('endpoint','=',endpointOf('flaky')).execute();
 broken.add(endpointOf('flaky'));
 await notice(seller,'Décima falla');await runNoticePushSweep({db,send});
 assert.equal(await owner('flaky'),null,'the tenth failure removes the subscription');

 // 7e. Logging out deletes that session's subscriptions (cascade).
 assert.ok(await owner('phone'));
 // The service worker's notification click marks the notice as read with the exact body sw.js sends (plain fetch, SuperJSON envelope).
 const swSource=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
 assert.ok(swSource.includes("JSON.stringify({ json: { action: 'read', ids: [id] } })"),'sw.js sends the SuperJSON envelope');
 const clicked=await createNotice(db,{userEmail:seller.email,kind:'task_assigned',title:'Tocada',body:'Desde la notificación'});
 const clickedId=clicked??'';assert.ok(clickedId,'notice for the click');
 const clickResponse=await mutateNotices(new Request('http://localhost/_api/notices',{method:'POST',headers:{cookie:seller.cookie,'content-type':'application/json'},body:JSON.stringify({json:{action:'read',ids:[clickedId]}})}));
 assert.equal(clickResponse.status,200,`notification click read: ${await clickResponse.text()}`);
 assert.ok((await db.selectFrom('crmNotices').select('readAt').where('id','=',clickedId).executeTakeFirstOrThrow()).readAt,'clicked notice is read');
 expectStatus(await call(logout,{user:seller,path:'/_api/auth/logout',body:{}}),200,'logout');
 assert.equal(await owner('phone'),null,'logout deletes the subscription');

 // ---- Phase 3: fallback email (§5.5) and the 08:00 summary (§5.6), with an injected sender. ----
 const mails:{to:string;subject:string;text:string}[]=[];
 const replies=new Map<string,NoticeEmailStatus[]>();
 const sendMail:NoticeEmailSender=async({to,subject,text})=>{mails.push({to,subject,text});return replies.get(to)?.shift()??'sent';};
 const mailsTo=(user:TestUser)=>mails.filter(mail=>mail.to===user.email);
 const appUrl='https://crm.hospeda.com.ar';
 const emailState=async(id:string)=>db.selectFrom('crmNotices').select(['emailedAt','emailFailedAt','emailAttempts','emailClaimedAt']).where('id','=',id).executeTakeFirstOrThrow();
 const due=async(id:string,interval='1 minute')=>{await db.updateTable('crmNotices').set({emailDueAt:sql`now()-${interval}::interval`}).where('id','=',id).execute();};
 const mailer=await makeUser({role:'user',tag:'nd-mailer'}),quiet=await makeUser({role:'user',tag:'nd-quiet'}),flakyMail=await makeUser({role:'user',tag:'nd-flaky-mail'});
 // Leftover due notices of other scripts must not count below.
 while((await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}})).claimed>0);
 mails.length=0;

 // 5. Due and unread → one email; not due yet → none; read → none; email off for the kind → none, failed; deactivated → none.
 const mailed=await notice(mailer,'Venta para mail');await due(mailed);
 const notDue=await notice(mailer,'Todavía no');
 const readMail=await notice(mailer,'Leído antes');await due(readMail);await db.updateTable('crmNotices').set({readAt:new Date()}).where('id','=',readMail).execute();
 expectStatus(await call(mutateNotices,{user:quiet,path:'/_api/notices',body:{action:'channel_preferences',channel:'email',preferences:{sale_decided:false}}}),200,'email off');
 const quietNotice=await notice(quiet,'Sin mail');await due(quietNotice);
 const retiredMail=await createNotice(db,{userEmail:retired.email,kind:'sale_decided',accountId:account,title:'Retirado'});assert.ok(retiredMail);await due(retiredMail);
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.deepEqual(mailsTo(mailer).map(mail=>mail.subject),['Venta para mail'],'only the due unread notice is mailed');
 assert.ok(mailsTo(mailer)[0]?.text.includes(`${appUrl}/accounts/${account}`),'the email links to the notice');
 assert.ok((await emailState(mailed)).emailedAt);assert.equal((await emailState(notDue)).emailedAt,null);
 assert.ok((await emailState(readMail)).emailFailedAt,'a read notice is closed without mail');
 assert.equal(mailsTo(quiet).length,0);assert.ok((await emailState(quietNotice)).emailFailedAt,'email off → failed, never sent');
 assert.equal(mails.filter(mail=>mail.to===retired.email).length,0,'deactivated users get no email');
 const afterFive=mails.length;await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.equal(mails.length,afterFive,'a second sweep sends nothing');

 // 6 + 7d. Retryable three times → failed after the third; uncertain (timeout, reset) → failed at once.
 replies.set(flakyMail.email,['retryable','retryable','retryable']);
 const retried=await notice(flakyMail,'Brevo 503');await due(retried);
 for(let attempt=1;attempt<=3;attempt++){
  await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
  const state=await emailState(retried);
  assert.equal(state.emailAttempts,attempt,`attempt ${attempt} recorded`);
  assert.equal(!!state.emailFailedAt,attempt===3,`failed only after the third attempt (${attempt})`);
 }
 assert.equal(mailsTo(flakyMail).length,3);
 replies.set(flakyMail.email,['uncertain']);
 const uncertain=await notice(flakyMail,'Timeout');await due(uncertain);
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.ok((await emailState(uncertain)).emailFailedAt,'uncertain is never resent');
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.equal(mailsTo(flakyMail).filter(mail=>mail.subject==='Timeout').length,1);

 // 7c. An abandoned claim (process died between send and mark) → failed, not resent.
 const abandoned=await notice(mailer,'Reclamo vencido');await due(abandoned);
 await db.updateTable('crmNotices').set({emailClaimedAt:sql`now()-interval '11 minutes'`}).where('id','=',abandoned).execute();
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.ok((await emailState(abandoned)).emailFailedAt);assert.ok(!mails.some(mail=>mail.subject==='Reclamo vencido'));

 // Owner decision (§9 T-011): an email due more than 96 hours ago is never sent; 95 hours still goes out.
 const ancient=await notice(mailer,'Hace 97 horas');await due(ancient,'97 hours');
 const recent=await notice(mailer,'Hace 95 horas');await due(recent,'95 hours');
 const beforeCap=await liveWork();
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.ok(!mails.some(mail=>mail.subject==='Hace 97 horas'),'older than 96 h is not mailed');assert.ok((await emailState(ancient)).emailFailedAt);
 assert.ok(mails.some(mail=>mail.subject==='Hace 95 horas'),'within 96 h is mailed');
 assert.equal(await liveWork(),beforeCap,'email marks keep the live version');

 // 7 (email). Two sweeps at once: one email per notice.
 const pair=await Promise.all([1,2,3].map(async n=>{const id=await notice(mailer,`Paralelo ${n}`);await due(id);return id;}));
 await Promise.all([runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}}),runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}})]);
 for(const n of [1,2,3])assert.equal(mails.filter(mail=>mail.subject===`Paralelo ${n}`).length,1,`parallel ${n} mailed once`);
 assert.ok((await Promise.all(pair.map(emailState))).every(state=>state.emailedAt));

 // §6: read between the batch claim and its send → not mailed. The first send reads the second notice.
 const firstOfTwo=await notice(mailer,'Primero del lote');await due(firstOfTwo,'2 minutes');
 const readMeanwhile=await notice(mailer,'Leído en el medio');await due(readMeanwhile,'1 minute');
 const readingSender:NoticeEmailSender=async input=>{if(input.subject==='Primero del lote')await db.updateTable('crmNotices').set({readAt:new Date()}).where('id','=',readMeanwhile).execute();return sendMail(input);};
 await runNoticeEmailSweep({db,send:readingSender,appUrl,log:()=>{}});
 assert.ok(mails.some(mail=>mail.subject==='Primero del lote'));
 assert.ok(!mails.some(mail=>mail.subject==='Leído en el medio'),'read meanwhile → not mailed');
 const readState=await emailState(readMeanwhile);assert.ok(readState.emailFailedAt);assert.equal(readState.emailClaimedAt,null);

 // Shutdown in the middle of a batch: the notices not yet attempted get their claim back and go out on the next sweep.
 const firstStop=await notice(mailer,'Antes del corte');await due(firstStop,'2 minutes');
 const afterStop=await notice(mailer,'Después del corte');await due(afterStop,'1 minute');
 let stopNow=false;
 const stoppingSender:NoticeEmailSender=async input=>{if(input.subject==='Antes del corte')stopNow=true;return sendMail(input);};
 await runNoticeEmailSweep({db,send:stoppingSender,appUrl,log:()=>{},shouldStop:()=>stopNow});
 assert.ok(mails.some(mail=>mail.subject==='Antes del corte'));assert.ok(!mails.some(mail=>mail.subject==='Después del corte'));
 const released=await emailState(afterStop);
 assert.equal(released.emailClaimedAt,null,'unsent claim released');assert.equal(released.emailFailedAt,null,'and not failed');
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.ok(mails.some(mail=>mail.subject==='Después del corte'),'sent on the next sweep');

 // 10. Notices from before migration 087 have no email_due_at: never mailed.
 const legacy=await notice(mailer,'Anterior a la 087');
 await db.updateTable('crmNotices').set({emailDueAt:null,createdAt:sql`now()-interval '3 days'`}).where('id','=',legacy).execute();
 await runNoticeEmailSweep({db,send:sendMail,appUrl,log:()=>{}});
 assert.ok(!mails.some(mail=>mail.subject==='Anterior a la 087'));

 // 8 + 7g + 7h. The 08:00 summary: tasks and unread notices of mailed kinds; daily notices created with push; once per day.
 const digestUser=await makeUser({role:'user',tag:'nd-digest'}),digestAccount=await makeAccount({assignedUserEmail:digestUser.email,nombre:`Hotel Resumen ${stamp}`});
 const today=localDay();
 await db.insertInto('crmTasks').values([{accountId:digestAccount,title:'Llamar hoy',typeId:'followup',assignedUserEmail:digestUser.email,dueDate:today,kind:'manual',origin:'self'},
  {accountId:digestAccount,title:'Vencida de antes',typeId:'followup',assignedUserEmail:digestUser.email,dueDate:addDaysTo(today,-3),kind:'manual',origin:'self'}]).execute();
 await createNotice(db,{userEmail:digestUser.email,kind:'sale_decided',accountId:digestAccount,title:'Venta en el resumen'});
 await createNotice(db,{userEmail:digestUser.email,kind:'task_assigned',accountId:digestAccount,title:'Tarea fuera del resumen'});
 expectStatus(await call(mutateNotices,{user:digestUser,path:'/_api/notices',body:{action:'channel_preferences',channel:'email',preferences:{task_assigned:false}}}),200,'digest prefs');
 const morning=await runMorningNotices({db,send:sendMail,appUrl});
 const digest=mailsTo(digestUser);
 assert.equal(digest.length,1,'one summary');
 assert.equal(digest[0]?.subject,'Tu día en Hospeda: 1 tarea para hoy');
 assert.ok(digest[0]?.text.includes(`Llamar hoy · Hotel Resumen ${stamp}`));assert.ok(digest[0]?.text.includes('Vencida de antes'));
 assert.ok(digest[0]?.text.includes('Venta en el resumen'));assert.ok(!digest[0]?.text.includes('Tarea fuera del resumen'),'kinds with email off stay out (7h)');
 assert.ok(morning.sent>=1);
 const dailies=await db.selectFrom('crmNotices').select(['kind','pushedAt','emailDueAt']).where('userEmail','=',digestUser.email).where('kind','in',['tasks_today','task_overdue']).execute();
 assert.deepEqual(dailies.map(row=>row.kind).sort(),['task_overdue','tasks_today'],'the 08:00 pass creates the daily notices');
 assert.ok(dailies.every(row=>row.pushedAt===null&&row.emailDueAt===null),'with push pending and no own email (7g)');
 assert.ok((await sql<{sentAt:Date|null}>`SELECT sent_at FROM crm_notice_digests WHERE user_email=${digestUser.email} AND day=${today}::date`.execute(db)).rows[0]?.sentAt,'digest row recorded as sent');
 await runMorningNotices({db,send:sendMail,appUrl});
 assert.equal(mailsTo(digestUser).length,1,'a second pass the same day sends nothing');

 // A summary Brevo rejects is recorded as failed and never retried that day.
 const rejected=await makeUser({role:'user',tag:'nd-rejected'});
 await db.insertInto('crmTasks').values({accountId:digestAccount,title:'Rechazado',typeId:'followup',assignedUserEmail:rejected.email,dueDate:today,kind:'manual',origin:'self'}).execute();
 replies.set(rejected.email,['failed']);
 await runMorningNotices({db,send:sendMail,appUrl});
 assert.ok((await sql<{failedAt:Date|null}>`SELECT failed_at FROM crm_notice_digests WHERE user_email=${rejected.email} AND day=${today}::date`.execute(db)).rows[0]?.failedAt,'failed summary recorded');
 await runMorningNotices({db,send:sendMail,appUrl});
 assert.equal(mailsTo(rejected).length,1,'a failed summary is not retried');

 // Without email (no Brevo key) the 08:00 pass still creates the daily notices with push, and mails nothing.
 const pushOnly=await makeUser({role:'user',tag:'nd-pushonly'});
 await db.insertInto('crmTasks').values({accountId:digestAccount,title:'Solo push',typeId:'followup',assignedUserEmail:pushOnly.email,dueDate:today,kind:'manual',origin:'self'}).execute();
 await runMorningNotices({db,send:null,appUrl:''});
 const pushOnlyDaily=await db.selectFrom('crmNotices').select('pushedAt').where('userEmail','=',pushOnly.email).where('kind','=','tasks_today').executeTakeFirst();
 assert.ok(pushOnlyDaily&&pushOnlyDaily.pushedAt===null,'daily notice created, pending push');
 assert.equal(mailsTo(pushOnly).length,0);
 assert.equal((await sql`SELECT 1 FROM crm_notice_digests WHERE user_email=${pushOnly.email}`.execute(db)).rows.length,0);

 // daily_summary off → no summary; nothing to list → no row and no email.
 const noSummary=await makeUser({role:'user',tag:'nd-nosummary'});
 await db.insertInto('crmTasks').values({accountId:digestAccount,title:'Sin resumen',typeId:'followup',assignedUserEmail:noSummary.email,dueDate:today,kind:'manual',origin:'self'}).execute();
 expectStatus(await call(mutateNotices,{user:noSummary,path:'/_api/notices',body:{action:'channel_preferences',channel:'email',preferences:{daily_summary:false}}}),200,'summary off');
 const idle=await makeUser({role:'user',tag:'nd-idle'});
 await runMorningNotices({db,send:sendMail,appUrl});
 assert.equal(mailsTo(noSummary).length,0,'daily_summary off');
 assert.ok((await db.selectFrom('crmNotices').select('id').where('userEmail','=',noSummary.email).where('kind','=','tasks_today').executeTakeFirst()),'daily notices still created');
 assert.equal(mailsTo(idle).length,0);
 assert.equal((await sql`SELECT 1 FROM crm_notice_digests WHERE user_email IN (${noSummary.email},${idle.email})`.execute(db)).rows.length,0,'no digest rows');
 console.log('notice delivery tests passed');
}finally{await finish();}
