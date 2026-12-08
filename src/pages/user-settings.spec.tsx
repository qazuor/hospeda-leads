import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';

const mocks=vi.hoisted(()=>({getProfile:vi.fn(),postProfile:vi.fn(),getNotices:vi.fn(),saveNotices:vi.fn(),getPushConfig:vi.fn(),subscribePush:vi.fn(),unsubscribePush:vi.fn(),theme:{mode:'auto',switchToLightMode:vi.fn(),switchToDarkMode:vi.fn(),switchToAutoMode:vi.fn()}}));
vi.mock('../endpoints/profile_GET.schema',()=>({getProfile:mocks.getProfile}));
vi.mock('../endpoints/profile_POST.schema',()=>({postProfile:mocks.postProfile}));
vi.mock('../endpoints/notices.schema',()=>({getNotices:mocks.getNotices,saveNotices:mocks.saveNotices}));
vi.mock('../endpoints/push.schema',()=>({getPushConfig:mocks.getPushConfig,subscribePush:mocks.subscribePush,unsubscribePush:mocks.unsubscribePush}));
vi.mock('../helpers/themeMode',()=>({useThemeMode:()=>mocks.theme}));
vi.mock('../helpers/useUserscriptStatus',()=>({useUserscriptStatus:()=>({version:null,connection:null,user:null}),useCurrentUserEmail:()=>'seller@example.com',recheckUserscript:vi.fn()}));
vi.mock('../helpers/useAuth',()=>({AUTH_QUERY_KEY:['auth'],useAuth:()=>({authState:{type:'authenticated',user:{id:2,email:'seller@example.com',displayName:'Morena',role:'user'}}})}));
import UserSettingsPage from './user-settings';

beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
beforeEach(()=>{vi.clearAllMocks();mocks.getProfile.mockResolvedValue({profile:{id:2,email:'seller@example.com',displayName:'Morena',fullName:null,phone:null,sex:null,senderEmail:null,role:'user'}});mocks.getNotices.mockResolvedValue({notices:[],preferences:{task_overdue:false,task_assigned:false},channels:{push:{business_replied:true,task_assigned:false},email:{business_replied:true,daily_summary:false}}});mocks.getPushConfig.mockResolvedValue({enabled:false,publicKey:null});});
afterEach(()=>{for(const key of ['serviceWorker','standalone','userAgent'])delete (navigator as unknown as Record<string,unknown>)[key];vi.unstubAllGlobals();});
afterEach(cleanup);
import {CrmApiError} from '../helpers/apiClient';
const mount=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><UserSettingsPage/></MemoryRouter></QueryClientProvider></MantineProvider>);

describe('Configuración (spec 111)',()=>{
 it('saves «Mis datos» and keeps the Hospeda email read-only',async()=>{
  mocks.postProfile.mockResolvedValue({ok:true,user:{id:2,email:'seller@example.com',displayName:'Mora',fullName:null,avatarUrl:null,role:'user'}});
  mount();
  const name=await screen.findByLabelText('Nombre para mostrar') as HTMLInputElement;
  expect((screen.getByLabelText(/Mail de Hospeda/) as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(name,{target:{value:'Mora'}});fireEvent.click(screen.getByRole('button',{name:'Guardar'}));
  await waitFor(()=>expect(mocks.postProfile).toHaveBeenCalled());
  expect(mocks.postProfile.mock.calls[0][0]).toEqual({displayName:'Mora',fullName:null,phone:null,sex:null});
 });
 it('shows every notice switch (a missing preference is on) and saves a change',async()=>{
  mocks.saveNotices.mockResolvedValue({updated:0});
  mount();
  const overdue=await screen.findByRole('switch',{name:'En el CRM: Una tarea se venció'}) as HTMLInputElement;
  expect(overdue.checked).toBe(false);expect((screen.getByRole('switch',{name:'En el CRM: Un negocio te responde'}) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('switch',{name:'En el CRM: Un negocio te responde'}));
  await waitFor(()=>expect(mocks.saveNotices).toHaveBeenCalled());
  expect(mocks.saveNotices.mock.calls[0][0]).toEqual({action:'preferences',preferences:{task_overdue:false,task_assigned:false,business_replied:false}});
 });
 it('says when the script is missing and switches the theme',async()=>{
  mount();
  expect(await screen.findByText(/Instalá el script de Hospeda/)).toBeTruthy();
  expect(screen.getByRole('link',{name:'Cómo instalar el script'}).getAttribute('href')).toBe('/userscript');
  fireEvent.click(screen.getByRole('button',{name:'Oscuro'}));expect(mocks.theme.switchToDarkMode).toHaveBeenCalled();
 });
 it('shows three columns, the daily rows inside the summary and the «Resumen de las 8» row',async()=>{
  mount();
  await screen.findByRole('switch',{name:'En el CRM: Un negocio te responde'});
  expect(screen.getAllByRole('columnheader').map(h=>h.textContent)).toEqual(['Cuándo','En el CRM','Notificación','Mail']);
  expect(screen.getAllByText('En el resumen (apagado)')).toHaveLength(2);
  expect(screen.queryByRole('switch',{name:'Mail: Tenés tareas para hoy'})).toBeNull();
  expect((screen.getByRole('switch',{name:'Mail: Resumen de las 8'}) as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByRole('switch',{name:'Notificación: Resumen de las 8'})).toBeNull();
  expect(screen.getByText(/El mail llega si no viste el aviso en 2 horas \(de noche, a las 8\)\./)).toBeTruthy();
 });
 it('saves each column through its own action',async()=>{
  mocks.saveNotices.mockResolvedValue({updated:0});
  mount();
  fireEvent.click(await screen.findByRole('switch',{name:'Notificación: Un negocio te responde'}));
  await waitFor(()=>expect(mocks.saveNotices).toHaveBeenCalledTimes(1));
  expect(mocks.saveNotices.mock.calls[0][0]).toMatchObject({action:'channel_preferences',channel:'push',preferences:{business_replied:false}});
  await waitFor(()=>expect((screen.getByRole('switch',{name:'Mail: Resumen de las 8'}) as HTMLInputElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('switch',{name:'Mail: Resumen de las 8'}));
  await waitFor(()=>expect(mocks.saveNotices).toHaveBeenCalledTimes(2));
  expect(mocks.saveNotices.mock.calls[1][0]).toMatchObject({action:'channel_preferences',channel:'email',preferences:{daily_summary:true}});
 });
 it('disables Notificación and Mail while «En el CRM» is off, explains it and keeps the saved values',async()=>{
  mount();
  const push=await screen.findByRole('switch',{name:/^Notificación: El admin te asigna una tarea\. Apagado porque no recibís este aviso en el CRM/}) as HTMLInputElement;
  const mail=screen.getByRole('switch',{name:/^Mail: El admin te asigna una tarea\. Apagado/}) as HTMLInputElement;
  expect(push.disabled).toBe(true);expect(mail.disabled).toBe(true);expect(push.checked).toBe(false);expect(mail.checked).toBe(true);
  expect((screen.getByRole('switch',{name:'Notificación: Un negocio te responde'}) as HTMLInputElement).disabled).toBe(false);
 });
});

describe('Notificaciones en este dispositivo (spec 115 §5.9)',()=>{
 const stubBrowser=({permission,subscribed=false}:{permission:NotificationPermission;subscribed?:boolean})=>{
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/abc',toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/abc',keys:{p256dh:'p'.repeat(20),auth:'a'.repeat(20)}}),unsubscribe:vi.fn().mockResolvedValue(true)};
  const pushManager={getSubscription:vi.fn().mockResolvedValue(subscribed?sub:null),subscribe:vi.fn().mockResolvedValue(sub)};
  const registration={pushManager};
  Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{register:vi.fn().mockResolvedValue(registration),ready:Promise.resolve(registration),getRegistration:vi.fn().mockResolvedValue(subscribed?registration:undefined)}});
  vi.stubGlobal('PushManager',class{});
  const notification=Object.assign(function(){},{permission});
  const requestPermission=vi.fn(async()=>{notification.permission='granted';return 'granted';});
  vi.stubGlobal('Notification',Object.assign(notification,{requestPermission}));
  return {pushManager,requestPermission,sub};
 };
 beforeEach(()=>{mocks.getPushConfig.mockResolvedValue({enabled:true,publicKey:'BKey_-0123456789abcdef'});mocks.subscribePush.mockResolvedValue({ok:true});mocks.unsubscribePush.mockResolvedValue({ok:true});});
 it('is hidden when the server sends no push',async()=>{
  stubBrowser({permission:'default'});mocks.getPushConfig.mockResolvedValue({enabled:false,publicKey:null});mount();
  await screen.findByRole('switch',{name:'En el CRM: Un negocio te responde'});
  expect(screen.queryByText('Notificaciones en este dispositivo')).toBeNull();
 });
 it('says the browser has no support',async()=>{mount();expect(await screen.findByText('Este navegador no muestra notificaciones.')).toBeTruthy();});
 it('asks an iPhone that has not installed the CRM to add it to the home screen',async()=>{
  Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'});Object.defineProperty(navigator,'standalone',{configurable:true,value:false});
  mount();expect(await screen.findByText(/En iPhone, primero agregá el CRM a la pantalla de inicio/)).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Activar notificaciones'})).toBeNull();
 });
 it('explains blocked permission',async()=>{stubBrowser({permission:'denied'});mount();expect(await screen.findByText('Las bloqueaste en el navegador. Para recibirlas, permitilas en la configuración del sitio.')).toBeTruthy();});
 it('activates once even when tapped twice, showing loading, and then shows «Activadas»',async()=>{
  const {pushManager}=stubBrowser({permission:'default'});
  let release:()=>void=()=>undefined;mocks.subscribePush.mockReturnValue(new Promise(resolve=>{release=()=>resolve({ok:true});}));
  mount();
  const button=await screen.findByRole('button',{name:'Activar notificaciones'});
  fireEvent.click(button);fireEvent.click(button);
  const loading=await screen.findByRole('button',{name:'Activando…'});expect((loading as HTMLButtonElement).disabled).toBe(true);
  await waitFor(()=>expect(mocks.subscribePush).toHaveBeenCalledTimes(1));
  release();
  expect(await screen.findByText('Activadas en este dispositivo')).toBeTruthy();
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);expect(screen.getByRole('button',{name:'Desactivar'})).toBeTruthy();
 });
 it('offers «Reintentar» after a failed subscription and keeps the granted permission',async()=>{
  const {requestPermission}=stubBrowser({permission:'default'});mocks.subscribePush.mockRejectedValueOnce(new CrmApiError('No se pudieron activar las notificaciones.',500));
  mount();fireEvent.click(await screen.findByRole('button',{name:'Activar notificaciones'}));
  expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron activar');
  fireEvent.click(await screen.findByRole('button',{name:'Reintentar'}));
  expect(await screen.findByText('Activadas en este dispositivo')).toBeTruthy();expect(requestPermission).toHaveBeenCalledTimes(1);
 });
 it('deactivates an enabled device on the server and in the browser',async()=>{
  const {sub}=stubBrowser({permission:'granted',subscribed:true});mount();
  fireEvent.click(await screen.findByRole('button',{name:'Desactivar'}));
  await waitFor(()=>expect(sub.unsubscribe).toHaveBeenCalled());
  expect(mocks.unsubscribePush).toHaveBeenCalledWith({endpoint:sub.endpoint});
  expect(await screen.findByRole('button',{name:'Activar notificaciones'})).toBeTruthy();
 });
 it('offers a retry when the push configuration fails to load',async()=>{
  stubBrowser({permission:'default'});mocks.getPushConfig.mockRejectedValueOnce(new CrmApiError('No pudimos cargar la configuración.',500));
  mount();
  expect(await screen.findByText('No pudimos cargar la configuración.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'Reintentar'}));
  expect(await screen.findByRole('button',{name:'Activar notificaciones'})).toBeTruthy();
 });
 it('shows a fallback message and «Reintentar» when the browser itself throws',async()=>{
  const {pushManager}=stubBrowser({permission:'default'});pushManager.subscribe.mockRejectedValueOnce(new DOMException('push service error','AbortError'));
  mount();fireEvent.click(await screen.findByRole('button',{name:'Activar notificaciones'}));
  expect((await screen.findByRole('alert')).textContent).toBe('No pudimos activar las notificaciones en este dispositivo.');
  fireEvent.click(await screen.findByRole('button',{name:'Reintentar'}));
  expect(await screen.findByText('Activadas en este dispositivo')).toBeTruthy();
 });
 it('explains what to do when the permission prompt is dismissed',async()=>{
  const {requestPermission}=stubBrowser({permission:'default'});requestPermission.mockImplementationOnce(async()=>'default');
  mount();fireEvent.click(await screen.findByRole('button',{name:'Activar notificaciones'}));
  expect(await screen.findByText('No diste permiso. Tocá "Activar notificaciones" para intentar de nuevo.')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Activar notificaciones'})).toBeTruthy();
 });
});
