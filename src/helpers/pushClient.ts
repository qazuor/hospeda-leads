import React from 'react';
import {getPushConfig,subscribePush,unsubscribePush} from '../endpoints/push.schema';

/** Where this browser stands for notifications: usable, unsupported, or an iPhone/iPad where the CRM must be added to the home screen first. */
export type PushSupport='ok'|'unsupported'|'ios-install';
/** What the device block shows (spec 115 §5.9): `denied` is the browser permission, `default` not asked yet, `granted` may or may not have a subscription. */
export type PushDeviceState='unsupported'|'ios-install'|'default'|'denied'|'enabled'|'granted-unsubscribed';

const WORKER_URL='/sw.js';
const isIos=():boolean=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=():boolean=>(navigator as Navigator&{standalone?:boolean}).standalone===true;

/** Decodes a base64url string (the VAPID public key) into the bytes `applicationServerKey` expects. */
export function base64UrlToBytes({value}:{value:string}):Uint8Array<ArrayBuffer> {
 const padded=(value+'='.repeat((4-value.length%4)%4)).replace(/-/g,'+').replace(/_/g,'/');
 const raw=atob(padded),bytes=new Uint8Array(new ArrayBuffer(raw.length));
 for(let index=0;index<raw.length;index++)bytes[index]=raw.charCodeAt(index);
 return bytes;
}

/** Detects whether this browser can show notifications. iOS Safari outside the installed app has no `PushManager`, so that case is checked first. */
export function pushSupport():PushSupport {
 if(typeof navigator==='undefined')return 'unsupported';
 if(isIos()&&!standalone())return 'ios-install';
 return 'serviceWorker' in navigator&&typeof window!=='undefined'&&'PushManager' in window&&'Notification' in window?'ok':'unsupported';
}

async function currentSubscription():Promise<PushSubscription|null> {
 const registration=await navigator.serviceWorker.getRegistration(WORKER_URL);
 return registration?registration.pushManager.getSubscription():null;
}

const OWNER_KEY='hospeda-crm:push-owner';
const normalized=(email:string)=>email.trim().toLowerCase();
/** Who turned notifications on in this browser (spec 115, owner decision 08/12/2026): only that user's sessions resync the subscription. */
export function pushOwner():string|null {try{return localStorage.getItem(OWNER_KEY);}catch{return null;}}
const setOwner=(email:string|null)=>{try{if(email)localStorage.setItem(OWNER_KEY,normalized(email));else localStorage.removeItem(OWNER_KEY);}catch{/* Storage may be unavailable. */}};
const isOwner=(userEmail:string)=>pushOwner()===normalized(userEmail);

/**
 * Resolves the state of this device for the settings block. Never throws: a failed lookup reads as «not subscribed». A browser
 * subscription that another user activated reads as «not subscribed» for this one, who gets «Activar».
 */
export async function pushDeviceState({userEmail}:{userEmail:string}):Promise<PushDeviceState> {
 const support=pushSupport();
 if(support!=='ok')return support;
 if(Notification.permission==='denied')return 'denied';
 if(Notification.permission==='default')return 'default';
 try{return (await currentSubscription())&&isOwner(userEmail)?'enabled':'granted-unsubscribed';}catch{return 'granted-unsubscribed';}
}

/** True when the browser subscription was made with another VAPID key than the server's (rotated key). A subscription that reports no key cannot be compared and is kept. */
function sameServerKey({subscription,publicKey}:{subscription:PushSubscription;publicKey:string}):boolean {
 const current=subscription.options?.applicationServerKey;
 if(!current)return true;
 const a=new Uint8Array(current),b=base64UrlToBytes({value:publicKey});
 return a.length===b.length&&a.every((byte,index)=>byte===b[index]);
}

/** An error whose message is already user-facing Spanish copy (the settings block shows it as is). */
const pushError=({message}:{message:string}):Error=>Object.assign(new Error(message),{name:'PushError'});
const READY_TIMEOUT_MS=10_000;
/** `serviceWorker.ready` never settles when the worker fails to install, so the wait is bounded and ends in a readable error. */
async function workerReady():Promise<ServiceWorkerRegistration> {
 let timer:ReturnType<typeof setTimeout>|undefined;
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(pushError({message:'El navegador no pudo preparar las notificaciones. Probá de nuevo en unos segundos.'})),READY_TIMEOUT_MS);});
 try{return await Promise.race([navigator.serviceWorker.ready,timeout]);}finally{clearTimeout(timer);}
}

const toBody=(subscription:PushSubscription)=>{
 const json=subscription.toJSON();
 return {endpoint:json.endpoint??subscription.endpoint,keys:{p256dh:json.keys?.p256dh??'',auth:json.keys?.auth??''},userAgent:navigator.userAgent.slice(0,300)};
};

/**
 * «Activar notificaciones»: asks for permission, registers the worker, subscribes with the server's VAPID key and tells the server.
 * Returns the resulting state. A failure after the permission was granted throws; the permission is kept so «Reintentar» does not ask again.
 */
export async function enablePush({publicKey,userEmail}:{publicKey:string;userEmail:string}):Promise<PushDeviceState> {
 const support=pushSupport();
 if(support!=='ok')return support;
 const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
 if(permission==='denied')return 'denied';
 if(permission!=='granted')return 'default';
 await navigator.serviceWorker.register(WORKER_URL);
 const registration=await workerReady();
 let existing=await registration.pushManager.getSubscription();
 // A subscription made with an old server key can never receive pushes: replace it.
 if(existing&&!sameServerKey({subscription:existing,publicKey})){await existing.unsubscribe();existing=null;}
 const subscription=existing??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:base64UrlToBytes({value:publicKey})});
 await subscribePush(toBody(subscription));
 setOwner(userEmail);
 return 'enabled';
}

/** «Desactivar»: removes the subscription on the server, then in the browser. A server failure throws before the browser one is dropped, so a retry still finds it. */
export async function disablePush():Promise<PushDeviceState> {
 const subscription=pushSupport()==='ok'?await currentSubscription():null;
 if(subscription){await unsubscribePush({endpoint:subscription.endpoint});await subscription.unsubscribe();}
 setOwner(null);
 return 'granted-unsubscribed';
}

/**
 * Runs on every app load after login: when the permission is already granted, the browser has a subscription and this user is the one
 * who activated it here, registers the worker and re-sends the subscription so the server row follows the current session (spec 115
 * §5.7). Another user on a shared browser does not inherit it (owner decision 08/12/2026). Silent: it never throws.
 */
export async function resyncPushSubscription({userEmail}:{userEmail:string}):Promise<void> {
 try{
  if(pushSupport()!=='ok'||Notification.permission!=='granted'||!isOwner(userEmail))return;
  const config=await getPushConfig();
  if(!config.enabled)return;
  await navigator.serviceWorker.register(WORKER_URL);
  const subscription=await currentSubscription();
  if(!subscription)return;
  // Stale key: drop the browser subscription instead of sending it, so the settings block offers «Activar».
  if(config.publicKey&&!sameServerKey({subscription,publicKey:config.publicKey})){await subscription.unsubscribe();setOwner(null);return;}
  await subscribePush(toBody(subscription));
 }catch{/* Best effort: the settings block shows the real state. */}
}

/** Logout helper: drops this browser's subscription without waiting on or failing the sign-out. The server row goes with the session (cascade). */
export function unsubscribeBrowserPush():void {
 try{
  setOwner(null);
  if(typeof navigator==='undefined'||!('serviceWorker' in navigator))return;
  void currentSubscription().then(subscription=>subscription?.unsubscribe()).catch(()=>undefined);
 }catch{/* Never block the logout. */}
}

/** Calls {@link resyncPushSubscription} once per mount while `enabled` (the authenticated shell). */
export function usePushResync({enabled,userEmail}:{enabled:boolean;userEmail:string|null}):void {
 const done=React.useRef(false);
 // The shell stays mounted across a session-expired re-login, so `enabled` going false re-arms the resync.
 React.useEffect(()=>{if(!enabled||!userEmail){done.current=false;return;}if(done.current)return;done.current=true;void resyncPushSubscription({userEmail});},[enabled,userEmail]);
}

/** Only a CRM path: one leading slash, never `//host` or `/\host`. */
const isCrmPath=(value:unknown):value is string=>typeof value==='string'&&/^\/(?![/\\])/.test(value);

/** Listens for the service worker's `notice-open` message (a notification click on an open CRM window) and navigates inside the SPA, keeping whatever the user typed. */
export function useNoticeOpenMessages({navigate}:{navigate:(link:string)=>void}):void {
 const latest=React.useRef(navigate);latest.current=navigate;
 React.useEffect(()=>{
  if(typeof navigator==='undefined'||!('serviceWorker' in navigator))return;
  const container=navigator.serviceWorker;
  const onMessage=(event:MessageEvent)=>{const data=event.data as {type?:unknown;link?:unknown}|null;if(data?.type==='notice-open'&&isCrmPath(data.link))latest.current(data.link);};
  container.addEventListener('message',onMessage);
  return ()=>container.removeEventListener('message',onMessage);
 },[]);
}
