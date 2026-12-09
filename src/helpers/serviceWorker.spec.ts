import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {beforeEach,describe,expect,it,vi} from 'vitest';

type Handler=(event:Record<string,unknown>)=>void;
const ORIGIN='https://crm.example.com';
const source=readFileSync('public/sw.js','utf8');

function load(){
 const handlers=new Map<string,Handler>();
 const showNotification=vi.fn().mockResolvedValue(undefined);
 const matchAll=vi.fn().mockResolvedValue([]),openWindow=vi.fn().mockResolvedValue(undefined),claim=vi.fn().mockResolvedValue(undefined);
 const skipWaiting=vi.fn(),fetchSpy=vi.fn().mockResolvedValue({ok:true});
 const self={addEventListener:(type:string,handler:Handler)=>handlers.set(type,handler),registration:{showNotification},clients:{matchAll,openWindow,claim},location:{origin:ORIGIN},skipWaiting};
 runInNewContext(source,{self,fetch:fetchSpy,URL,JSON,Promise});
 const waited:Promise<unknown>[]=[];
 const dispatch=(type:string,event:Record<string,unknown>)=>{handlers.get(type)?.({...event,waitUntil:(promise:Promise<unknown>)=>{waited.push(promise);}});return Promise.all(waited);};
 return {dispatch,showNotification,matchAll,openWindow,claim,skipWaiting,fetchSpy};
}
const windowClient=(url:string,extra:Record<string,unknown>={})=>({url,focused:false,visibilityState:'hidden',focus:vi.fn().mockResolvedValue(undefined),postMessage:vi.fn(),...extra});
const click=(data:Record<string,unknown>)=>({notification:{close:vi.fn(),data}});

let sw:ReturnType<typeof load>;
beforeEach(()=>{sw=load();});

describe('service worker (spec 115 §5.8)',()=>{
 it('activates immediately and claims open tabs',async()=>{
  await sw.dispatch('install',{});expect(sw.skipWaiting).toHaveBeenCalled();
  await sw.dispatch('activate',{});expect(sw.claim).toHaveBeenCalled();
 });
 it('shows the pushed notice with a per-notice tag and its link',async()=>{
  await sw.dispatch('push',{data:{json:()=>({id:7,title:'Tarea',body:'Vence hoy',link:'/tasks'})}});
  expect(sw.showNotification).toHaveBeenCalledWith('Tarea',expect.objectContaining({body:'Vence hoy',tag:'notice-7',data:{id:'7',link:'/tasks'}}));
 });
 it('still shows a notification when the payload is unreadable',async()=>{
  await sw.dispatch('push',{data:{json:()=>{throw new Error('bad');}}});
  expect(sw.showNotification).toHaveBeenCalledWith('Hospeda CRM',expect.objectContaining({tag:'notice-',data:{id:'',link:null}}));
 });
 it('focuses the open CRM window, tells it to navigate and marks the notice as read',async()=>{
  const hidden=windowClient(`${ORIGIN}/a`),visible=windowClient(`${ORIGIN}/b`,{visibilityState:'visible'}),other=windowClient('https://other.example.com/');
  sw.matchAll.mockResolvedValue([other,hidden,visible]);
  const event=click({id:'7',link:'/accounts/3?tab=x#top'});
  await sw.dispatch('notificationclick',event);
  expect(event.notification.close).toHaveBeenCalled();
  expect(visible.focus).toHaveBeenCalled();expect(visible.postMessage).toHaveBeenCalledWith({type:'notice-open',link:'/accounts/3?tab=x#top'});
  expect(hidden.focus).not.toHaveBeenCalled();expect(other.focus).not.toHaveBeenCalled();expect(sw.openWindow).not.toHaveBeenCalled();
  expect(sw.fetchSpy).toHaveBeenCalledWith('/_api/notices',expect.objectContaining({method:'POST',body:JSON.stringify({json:{action:'read',ids:['7']}})}));
 });
 it('opens a new window when no CRM window is open',async()=>{
  sw.matchAll.mockResolvedValue([windowClient('https://other.example.com/')]);
  await sw.dispatch('notificationclick',click({id:'7',link:'/tasks'}));
  expect(sw.openWindow).toHaveBeenCalledWith('/tasks');
 });
 it('sends an external or protocol-relative link to the home page',async()=>{
  await sw.dispatch('notificationclick',click({id:'7',link:'https://evil.example.com/x'}));
  expect(sw.openWindow).toHaveBeenLastCalledWith('/');
  await sw.dispatch('notificationclick',click({id:'7',link:'/.//evil.example.com/x'}));
  expect(sw.openWindow).toHaveBeenLastCalledWith('/');
 });
 it('does not call the server when the notification has no id',async()=>{
  await sw.dispatch('notificationclick',click({link:'/tasks'}));
  expect(sw.fetchSpy).not.toHaveBeenCalled();expect(sw.openWindow).toHaveBeenCalledWith('/tasks');
 });
});
