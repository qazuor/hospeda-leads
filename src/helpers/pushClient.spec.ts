import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderHook} from '@testing-library/react';

const mocks=vi.hoisted(()=>({getPushConfig:vi.fn(),subscribePush:vi.fn(),unsubscribePush:vi.fn()}));
vi.mock('../endpoints/push.schema',()=>mocks);
import {base64UrlToBytes,disablePush,enablePush,pushDeviceState,pushOwner,pushSupport,resyncPushSubscription,unsubscribeBrowserPush,useNoticeOpenMessages,usePushResync} from './pushClient';

const ENDPOINT='https://fcm.googleapis.com/fcm/send/abc';
const A='ana@example.com',B='beto@example.com',OWNER_KEY='hospeda-crm:push-owner';
const ownedBy=(email:string)=>localStorage.setItem(OWNER_KEY,email);
const subscription=(key?:number[])=>({endpoint:ENDPOINT,...(key?{options:{applicationServerKey:new Uint8Array(key).buffer}}:{}),toJSON:()=>({endpoint:ENDPOINT,keys:{p256dh:'p'.repeat(20),auth:'a'.repeat(20)}}),unsubscribe:vi.fn().mockResolvedValue(true)});
type Sub=ReturnType<typeof subscription>;
const setNavigator=(key:string,value:unknown)=>Object.defineProperty(navigator,key,{value,configurable:true});
function install({permission='default',existing=null,standalone}:{permission?:NotificationPermission;existing?:Sub|null;standalone?:boolean}={}){
 const pushManager={getSubscription:vi.fn().mockResolvedValue(existing),subscribe:vi.fn().mockResolvedValue(subscription())};
 const registration={pushManager};
 const sw={register:vi.fn().mockResolvedValue(registration),ready:Promise.resolve(registration),getRegistration:vi.fn().mockResolvedValue(existing===null&&permission!=='granted'?undefined:registration)};
 setNavigator('serviceWorker',sw);if(standalone!==undefined)setNavigator('standalone',standalone);
 vi.stubGlobal('PushManager',class{});
 const requestPermission=vi.fn().mockResolvedValue('granted');
 vi.stubGlobal('Notification',Object.assign(function(){},{permission,requestPermission}));
 return {pushManager,sw,requestPermission};
}
const uninstall=()=>{for(const key of ['serviceWorker','standalone','userAgent','platform','maxTouchPoints'])delete (navigator as unknown as Record<string,unknown>)[key];vi.unstubAllGlobals();};
beforeEach(()=>{vi.clearAllMocks();localStorage.clear();ownedBy(A);mocks.subscribePush.mockResolvedValue({ok:true});mocks.unsubscribePush.mockResolvedValue({ok:true});mocks.getPushConfig.mockResolvedValue({enabled:true,publicKey:'k'});});
afterEach(uninstall);

describe('pushClient (spec 115)',()=>{
 it('decodes a base64url key into bytes',()=>{expect(Array.from(base64UrlToBytes({value:'-_8'}))).toEqual([251,255]);});
 it('detects support, missing support and an iPhone that has not installed the app',()=>{
  expect(pushSupport()).toBe('unsupported');
  install();expect(pushSupport()).toBe('ok');
  setNavigator('userAgent','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
  install({standalone:false});expect(pushSupport()).toBe('ios-install');
  install({standalone:true});expect(pushSupport()).toBe('ok');
 });
 it('reports the device state from the permission and the subscription',async()=>{
  install({permission:'denied'});expect(await pushDeviceState({userEmail:A})).toBe('denied');
  install({permission:'default'});expect(await pushDeviceState({userEmail:A})).toBe('default');
  install({permission:'granted'});expect(await pushDeviceState({userEmail:A})).toBe('granted-unsubscribed');
  install({permission:'granted',existing:subscription()});expect(await pushDeviceState({userEmail:A})).toBe('enabled');
 });
 it('asks permission, subscribes with the VAPID key and tells the server',async()=>{
  const {pushManager,sw}=install();
  expect(await enablePush({publicKey:'-_8',userEmail:A})).toBe('enabled');
  expect(sw.register).toHaveBeenCalledWith('/sw.js');
  expect(pushManager.subscribe.mock.calls[0][0].userVisibleOnly).toBe(true);
  expect(Array.from(pushManager.subscribe.mock.calls[0][0].applicationServerKey as Uint8Array)).toEqual([251,255]);
  expect(mocks.subscribePush).toHaveBeenCalledWith(expect.objectContaining({endpoint:ENDPOINT,keys:{p256dh:'p'.repeat(20),auth:'a'.repeat(20)}}));
 });
 it('does not subscribe when the permission is denied',async()=>{
  const {pushManager,requestPermission}=install();requestPermission.mockResolvedValue('denied');
  expect(await enablePush({publicKey:'k',userEmail:A})).toBe('denied');expect(pushManager.subscribe).not.toHaveBeenCalled();expect(mocks.subscribePush).not.toHaveBeenCalled();
 });
 it('keeps the permission and throws when the server rejects the subscription, then reuses the browser subscription on retry',async()=>{
  const existing=subscription(),{pushManager,requestPermission}=install({permission:'granted',existing});
  mocks.subscribePush.mockRejectedValueOnce(new Error('boom'));
  await expect(enablePush({publicKey:'k',userEmail:A})).rejects.toThrow('boom');
  expect(requestPermission).not.toHaveBeenCalled();
  expect(await enablePush({publicKey:'k',userEmail:A})).toBe('enabled');expect(pushManager.subscribe).not.toHaveBeenCalled();
 });
 it('unsubscribes on the server and then in the browser; a server failure keeps the browser subscription',async()=>{
  const existing=subscription();install({permission:'granted',existing});
  mocks.unsubscribePush.mockRejectedValueOnce(new Error('down'));
  await expect(disablePush()).rejects.toThrow('down');expect(existing.unsubscribe).not.toHaveBeenCalled();
  expect(await disablePush()).toBe('granted-unsubscribed');
  expect(mocks.unsubscribePush).toHaveBeenLastCalledWith({endpoint:ENDPOINT});expect(existing.unsubscribe).toHaveBeenCalled();
 });
 it('re-sends the subscription on load only with permission granted and an existing subscription',async()=>{
  install({permission:'default'});await resyncPushSubscription({userEmail:A});expect(mocks.subscribePush).not.toHaveBeenCalled();
  const {sw}=install({permission:'granted'});await resyncPushSubscription({userEmail:A});expect(sw.register).toHaveBeenCalled();expect(mocks.subscribePush).not.toHaveBeenCalled();
  install({permission:'granted',existing:subscription()});await resyncPushSubscription({userEmail:A});expect(mocks.subscribePush).toHaveBeenCalledTimes(1);
  mocks.getPushConfig.mockResolvedValue({enabled:false,publicKey:null});await resyncPushSubscription({userEmail:A});expect(mocks.subscribePush).toHaveBeenCalledTimes(1);
 });
 it('never throws when the resync or the logout unsubscribe fail',async()=>{
  const existing=subscription();existing.unsubscribe.mockRejectedValue(new Error('x'));install({permission:'granted',existing});
  mocks.subscribePush.mockRejectedValue(new Error('x'));await expect(resyncPushSubscription({userEmail:A})).resolves.toBeUndefined();
  expect(()=>unsubscribeBrowserPush()).not.toThrow();await vi.waitFor(()=>expect(existing.unsubscribe).toHaveBeenCalled());
  uninstall();expect(()=>unsubscribeBrowserPush()).not.toThrow();
 });

 it('replaces a subscription made with another server key when enabling',async()=>{
  const stale=subscription([1,2]),{pushManager}=install({permission:'granted',existing:stale});
  expect(await enablePush({publicKey:'-_8',userEmail:A})).toBe('enabled');
  expect(stale.unsubscribe).toHaveBeenCalled();expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
 });
 it('keeps a subscription made with the current server key when enabling',async()=>{
  const current=subscription([251,255]),{pushManager}=install({permission:'granted',existing:current});
  expect(await enablePush({publicKey:'-_8',userEmail:A})).toBe('enabled');
  expect(current.unsubscribe).not.toHaveBeenCalled();expect(pushManager.subscribe).not.toHaveBeenCalled();
 });
 it('drops a stale subscription on load instead of sending it',async()=>{
  const stale=subscription([1,2]);install({permission:'granted',existing:stale});mocks.getPushConfig.mockResolvedValue({enabled:true,publicKey:'-_8'});
  await resyncPushSubscription({userEmail:A});
  expect(stale.unsubscribe).toHaveBeenCalled();expect(mocks.subscribePush).not.toHaveBeenCalled();
 });
 it('fails with a Spanish error when the worker never becomes ready',async()=>{
  vi.useFakeTimers();
  try{
   const {sw}=install();Object.defineProperty(sw,'ready',{value:new Promise(()=>undefined)});
   const result=expect(enablePush({publicKey:'k',userEmail:A})).rejects.toThrow(/no pudo preparar las notificaciones/);
   await vi.advanceTimersByTimeAsync(10_000);await result;
  }finally{vi.useRealTimers();}
 });
});

describe('push owner on a shared browser (owner decision 08/12/2026)',()=>{
 it('records who activated notifications and forgets it on disable and on logout',async()=>{
  localStorage.clear();install({permission:'granted'});
  await enablePush({publicKey:'-_8',userEmail:'Ana@Example.com '});expect(pushOwner()).toBe(A);
  install({permission:'granted',existing:subscription()});await disablePush();expect(pushOwner()).toBeNull();
  ownedBy(A);unsubscribeBrowserPush();expect(pushOwner()).toBeNull();
 });
 it('does not hand the subscription to another user who logs in on the same browser',async()=>{
  install({permission:'granted',existing:subscription()});
  await resyncPushSubscription({userEmail:B});expect(mocks.subscribePush).not.toHaveBeenCalled();
  expect(await pushDeviceState({userEmail:B})).toBe('granted-unsubscribed');
  expect(await pushDeviceState({userEmail:A})).toBe('enabled');
  await resyncPushSubscription({userEmail:A});expect(mocks.subscribePush).toHaveBeenCalledTimes(1);
 });
 it('lets the other user take the device over by activating it',async()=>{
  const {pushManager}=install({permission:'granted',existing:subscription()});
  expect(await enablePush({publicKey:'k',userEmail:B})).toBe('enabled');
  expect(pushManager.subscribe).not.toHaveBeenCalled();expect(mocks.subscribePush).toHaveBeenCalledTimes(1);expect(pushOwner()).toBe(B);
 });
 it('forgets the owner when a stale key subscription is dropped',async()=>{
  install({permission:'granted',existing:subscription([1,2])});mocks.getPushConfig.mockResolvedValue({enabled:true,publicKey:'-_8'});
  await resyncPushSubscription({userEmail:A});expect(pushOwner()).toBeNull();
 });
});

describe('usePushResync',()=>{
 it('resyncs once per session, again after the session expires and the user logs back in',async()=>{
  install({permission:'granted',existing:subscription()});
  const {rerender}=renderHook(({enabled})=>usePushResync({enabled,userEmail:A}),{initialProps:{enabled:true}});
  await vi.waitFor(()=>expect(mocks.subscribePush).toHaveBeenCalledTimes(1));
  rerender({enabled:true});expect(mocks.getPushConfig).toHaveBeenCalledTimes(1);
  rerender({enabled:false});rerender({enabled:true});
  await vi.waitFor(()=>expect(mocks.subscribePush).toHaveBeenCalledTimes(2));
 });
});

describe('useNoticeOpenMessages',()=>{
 const listen=()=>{
  const listeners=new Set<(event:MessageEvent)=>void>();
  setNavigator('serviceWorker',{addEventListener:(_:string,fn:(event:MessageEvent)=>void)=>listeners.add(fn),removeEventListener:(_:string,fn:(event:MessageEvent)=>void)=>listeners.delete(fn)});
  return {listeners,send:(data:unknown)=>listeners.forEach(fn=>fn({data} as MessageEvent))};
 };
 it('navigates inside the app for a CRM path and unsubscribes on unmount',()=>{
  const {send,listeners}=listen(),navigate=vi.fn();
  const {unmount}=renderHook(()=>useNoticeOpenMessages({navigate}));
  send({type:'notice-open',link:'/accounts/3?tab=x'});expect(navigate).toHaveBeenCalledWith('/accounts/3?tab=x');
  unmount();expect(listeners.size).toBe(0);
 });
 it('ignores other messages and anything that is not a single-slash path',()=>{
  const {send}=listen(),navigate=vi.fn();
  renderHook(()=>useNoticeOpenMessages({navigate}));
  for(const data of [{type:'other',link:'/x'},{type:'notice-open',link:'//evil.example.com'},{type:'notice-open',link:'/\\evil.example.com'},{type:'notice-open',link:'https://evil.example.com'},{type:'notice-open',link:'tasks'},{type:'notice-open'},null,'notice-open'])send(data);
  expect(navigate).not.toHaveBeenCalled();
 });
});
