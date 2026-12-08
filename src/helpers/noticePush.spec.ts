import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {Kysely} from 'kysely';
import type {DB} from './schema';
import {PUSH_BODY_MAX,PUSH_TITLE_MAX,classifyPushError,noticePushPayload,noticePushTopic,pushConfig,pushDeliveryEnabled,scheduleNoticePushSweep,type PushSweepResult} from './noticePush';

describe('pushConfig (spec 115 §5.4)',()=>{
 it('needs both VAPID keys and defaults the subject',()=>{
  expect(pushConfig({env:{}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub'}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:' '}})).toBeNull();
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv'}})).toEqual({publicKey:'pub',privateKey:'priv',subject:'mailto:notificaciones@hospeda.com.ar'});
  expect(pushConfig({env:{VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv',VAPID_SUBJECT:'mailto:x@example.com'}})?.subject).toBe('mailto:x@example.com');
 });
 it('is enabled only on an allowed host with keys',()=>{
  const env={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:'https://crm.hospeda.com.ar',VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv'};
  expect(pushDeliveryEnabled({env})).toBe(true);
  expect(pushDeliveryEnabled({env:{...env,VAPID_PRIVATE_KEY:undefined}})).toBe(false);
  expect(pushDeliveryEnabled({env:{...env,PUBLIC_APP_URL:'http://localhost:5173'}})).toBe(false);
 });
});

describe('noticePushPayload',()=>{
 it('keeps id, title, body and link',()=>{
  // Arrange
  const notice={id:'7',title:'Te respondió un negocio',body:'Hotel Sol',link:'/inbox?account=3'};
  // Act
  const payload=JSON.parse(noticePushPayload(notice));
  // Assert
  expect(payload).toEqual(notice);
 });
 it('keeps a null link',()=>{
  expect(JSON.parse(noticePushPayload({id:'1',title:'t',body:'',link:null})).link).toBeNull();
 });
 it('cuts the body to 200 characters without splitting a character',()=>{
  const body='ñ'.repeat(250)+'😀';
  const cut=JSON.parse(noticePushPayload({id:'1',title:'t',body,link:null})).body as string;
  expect([...cut]).toHaveLength(PUSH_BODY_MAX);
  expect(cut.endsWith('…')).toBe(true);
  expect(JSON.parse(noticePushPayload({id:'1',title:'t',body:'x'.repeat(200),link:null})).body).toBe('x'.repeat(200));
 });
 it('cuts the title to 120 characters',()=>{
  const title=JSON.parse(noticePushPayload({id:'1',title:'t'.repeat(500),body:'',link:null})).title as string;
  expect([...title]).toHaveLength(PUSH_TITLE_MAX);
 });
 it('stays well under the 3 KB payload budget',()=>{
  expect(Buffer.byteLength(noticePushPayload({id:'9223372036854775807',title:'😀'.repeat(500),body:'😀'.repeat(5000),link:'/accounts/123456789'}))).toBeLessThan(3000);
 });
});

describe('noticePushTopic',()=>{
 it('uses only URL-safe base64 characters and at most 32 of them, even for the largest id',()=>{
  const topic=noticePushTopic({id:'9223372036854775807'});
  expect(topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  expect(noticePushTopic({id:'1'})).not.toBe(noticePushTopic({id:'2'}));
 });
});

describe('classifyPushError',()=>{
 it('treats 404 and 410 as a gone subscription and anything else as a failure',()=>{
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:404})})).toBe('gone');
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:410})})).toBe('gone');
  expect(classifyPushError({error:Object.assign(new Error('x'),{statusCode:429})})).toBe('failed');
  expect(classifyPushError({error:new Error('Socket timeout')})).toBe('failed');
  expect(classifyPushError({error:null})).toBe('failed');
 });
});

describe('scheduleNoticePushSweep',()=>{
 const db={} as Kysely<DB>;
 const on={NOTICE_DELIVERY_ENABLED:'1',PUBLIC_APP_URL:'https://crm.hospeda.com.ar',VAPID_PUBLIC_KEY:'pub',VAPID_PRIVATE_KEY:'priv'};
 const empty:PushSweepResult={expired:0,claimed:0,sent:0,skipped:0,removed:0,failed:0};
 beforeEach(()=>{vi.useFakeTimers();});
 afterEach(()=>{vi.useRealTimers();});
 const setup=(env:Record<string,string>,sweep=vi.fn(async()=>empty))=>{
  const expire=vi.fn(async()=>0),getSender=vi.fn(async()=>vi.fn(async()=>undefined)),log=vi.fn();
  const stop=scheduleNoticePushSweep({db,intervalMs:1000,env,sweep,expire,getSender,log});
  return {sweep,expire,getSender,log,stop};
 };
 it('only expires stale notices where push is off, so the pending index still empties',async()=>{
  // Arrange
  const {sweep,expire,stop}=setup({...on,NOTICE_DELIVERY_ENABLED:''});
  // Act
  await vi.advanceTimersByTimeAsync(1000);
  // Assert
  expect(expire).toHaveBeenCalledTimes(1);expect(sweep).not.toHaveBeenCalled();
  await stop();
 });
 it('expires without VAPID keys too',async()=>{
  const {sweep,expire,stop}=setup({...on,VAPID_PRIVATE_KEY:''});
  await vi.advanceTimersByTimeAsync(1000);
  expect(expire).toHaveBeenCalledTimes(1);expect(sweep).not.toHaveBeenCalled();
  await stop();
 });
 it('runs the sweep where delivery is allowed',async()=>{
  const {sweep,stop}=setup(on);
  await vi.advanceTimersByTimeAsync(2000);
  expect(sweep).toHaveBeenCalledTimes(2);
  await stop();
 });
 it('skips a tick while the previous one still runs, and stop waits for it',async()=>{
  let release=()=>{};
  const sweep=vi.fn(()=>new Promise<PushSweepResult>(resolve=>{release=()=>resolve(empty);}));
  const {stop}=setup(on,sweep);
  await vi.advanceTimersByTimeAsync(3000);
  expect(sweep).toHaveBeenCalledTimes(1);
  let stopped=false;const done=stop().then(()=>{stopped=true;});
  await vi.advanceTimersByTimeAsync(0);
  expect(stopped).toBe(false);
  release();await done;
  expect(stopped).toBe(true);
  await vi.advanceTimersByTimeAsync(5000);
  expect(sweep).toHaveBeenCalledTimes(1);
 });
 it('logs a failed sweep and keeps going',async()=>{
  const sweep=vi.fn(async():Promise<PushSweepResult>=>{throw new Error('db down');});
  const {log,stop}=setup(on,sweep);
  await vi.advanceTimersByTimeAsync(2000);
  expect(log).toHaveBeenCalledWith('Notice push sweep failed: db down');
  expect(sweep).toHaveBeenCalledTimes(2);
  await stop();
 });
});
