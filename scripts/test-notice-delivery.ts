import assert from 'node:assert/strict';
import {sql} from 'kysely';
import {post as mutateNotices} from '../src/endpoints/notices';
import {config as pushConfigGET,subscribe,unsubscribe} from '../src/endpoints/push';
import type {PushConfigOutput} from '../src/endpoints/push.schema';
import {handle as logout} from '../src/endpoints/auth/logout_POST';
import {createNotice} from '../src/helpers/notices';
import {runNoticePushSweep,type PushSender,type PushTarget} from '../src/helpers/noticePush';
import {setServerSession} from '../src/helpers/getSetServerSession';
import {call,db,expectStatus,finish,makeAccount,makeUser,stamp,type ApiError,type TestUser} from './spec111TestKit';

/**
 * Spec 115 §7.2 (phase 2, push): the sweep with an injected sender, the /_api/push endpoints, session cascade and live version.
 * Email and the 08:00 summary join this script in phase 3.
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
 expectStatus(await call(logout,{user:seller,path:'/_api/auth/logout',body:{}}),200,'logout');
 assert.equal(await owner('phone'),null,'logout deletes the subscription');
 console.log('notice delivery tests passed');
}finally{await finish();}
