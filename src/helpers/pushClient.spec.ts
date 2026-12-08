import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({getPushConfig:vi.fn(),subscribePush:vi.fn(),unsubscribePush:vi.fn()}));
vi.mock('../endpoints/push.schema',()=>mocks);
import {base64UrlToBytes,disablePush,enablePush,pushDeviceState,pushSupport,resyncPushSubscription,unsubscribeBrowserPush} from './pushClient';

const ENDPOINT='https://fcm.googleapis.com/fcm/send/abc';
const subscription=()=>({endpoint:ENDPOINT,toJSON:()=>({endpoint:ENDPOINT,keys:{p256dh:'p'.repeat(20),auth:'a'.repeat(20)}}),unsubscribe:vi.fn().mockResolvedValue(true)});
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
beforeEach(()=>{vi.clearAllMocks();mocks.subscribePush.mockResolvedValue({ok:true});mocks.unsubscribePush.mockResolvedValue({ok:true});mocks.getPushConfig.mockResolvedValue({enabled:true,publicKey:'k'});});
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
  install({permission:'denied'});expect(await pushDeviceState()).toBe('denied');
  install({permission:'default'});expect(await pushDeviceState()).toBe('default');
  install({permission:'granted'});expect(await pushDeviceState()).toBe('granted-unsubscribed');
  install({permission:'granted',existing:subscription()});expect(await pushDeviceState()).toBe('enabled');
 });
 it('asks permission, subscribes with the VAPID key and tells the server',async()=>{
  const {pushManager,sw}=install();
  expect(await enablePush({publicKey:'-_8'})).toBe('enabled');
  expect(sw.register).toHaveBeenCalledWith('/sw.js');
  expect(pushManager.subscribe.mock.calls[0][0].userVisibleOnly).toBe(true);
  expect(Array.from(pushManager.subscribe.mock.calls[0][0].applicationServerKey as Uint8Array)).toEqual([251,255]);
  expect(mocks.subscribePush).toHaveBeenCalledWith(expect.objectContaining({endpoint:ENDPOINT,keys:{p256dh:'p'.repeat(20),auth:'a'.repeat(20)}}));
 });
 it('does not subscribe when the permission is denied',async()=>{
  const {pushManager,requestPermission}=install();requestPermission.mockResolvedValue('denied');
  expect(await enablePush({publicKey:'k'})).toBe('denied');expect(pushManager.subscribe).not.toHaveBeenCalled();expect(mocks.subscribePush).not.toHaveBeenCalled();
 });
 it('keeps the permission and throws when the server rejects the subscription, then reuses the browser subscription on retry',async()=>{
  const existing=subscription(),{pushManager,requestPermission}=install({permission:'granted',existing});
  mocks.subscribePush.mockRejectedValueOnce(new Error('boom'));
  await expect(enablePush({publicKey:'k'})).rejects.toThrow('boom');
  expect(requestPermission).not.toHaveBeenCalled();
  expect(await enablePush({publicKey:'k'})).toBe('enabled');expect(pushManager.subscribe).not.toHaveBeenCalled();
 });
 it('unsubscribes on the server and then in the browser; a server failure keeps the browser subscription',async()=>{
  const existing=subscription();install({permission:'granted',existing});
  mocks.unsubscribePush.mockRejectedValueOnce(new Error('down'));
  await expect(disablePush()).rejects.toThrow('down');expect(existing.unsubscribe).not.toHaveBeenCalled();
  expect(await disablePush()).toBe('granted-unsubscribed');
  expect(mocks.unsubscribePush).toHaveBeenLastCalledWith({endpoint:ENDPOINT});expect(existing.unsubscribe).toHaveBeenCalled();
 });
 it('re-sends the subscription on load only with permission granted and an existing subscription',async()=>{
  install({permission:'default'});await resyncPushSubscription();expect(mocks.subscribePush).not.toHaveBeenCalled();
  const {sw}=install({permission:'granted'});await resyncPushSubscription();expect(sw.register).toHaveBeenCalled();expect(mocks.subscribePush).not.toHaveBeenCalled();
  install({permission:'granted',existing:subscription()});await resyncPushSubscription();expect(mocks.subscribePush).toHaveBeenCalledTimes(1);
  mocks.getPushConfig.mockResolvedValue({enabled:false,publicKey:null});await resyncPushSubscription();expect(mocks.subscribePush).toHaveBeenCalledTimes(1);
 });
 it('never throws when the resync or the logout unsubscribe fail',async()=>{
  const existing=subscription();existing.unsubscribe.mockRejectedValue(new Error('x'));install({permission:'granted',existing});
  mocks.subscribePush.mockRejectedValue(new Error('x'));await expect(resyncPushSubscription()).resolves.toBeUndefined();
  expect(()=>unsubscribeBrowserPush()).not.toThrow();await vi.waitFor(()=>expect(existing.unsubscribe).toHaveBeenCalled());
  uninstall();expect(()=>unsubscribeBrowserPush()).not.toThrow();
 });
});
