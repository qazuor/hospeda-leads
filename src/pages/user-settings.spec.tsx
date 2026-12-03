import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';

const mocks=vi.hoisted(()=>({getProfile:vi.fn(),postProfile:vi.fn(),getNotices:vi.fn(),saveNotices:vi.fn(),theme:{mode:'auto',switchToLightMode:vi.fn(),switchToDarkMode:vi.fn(),switchToAutoMode:vi.fn()}}));
vi.mock('../endpoints/profile_GET.schema',()=>({getProfile:mocks.getProfile}));
vi.mock('../endpoints/profile_POST.schema',()=>({postProfile:mocks.postProfile}));
vi.mock('../endpoints/notices.schema',()=>({getNotices:mocks.getNotices,saveNotices:mocks.saveNotices}));
vi.mock('../helpers/themeMode',()=>({useThemeMode:()=>mocks.theme}));
vi.mock('../helpers/useUserscriptStatus',()=>({useUserscriptStatus:()=>({version:null,connection:null,user:null}),useCurrentUserEmail:()=>'seller@example.com',recheckUserscript:vi.fn()}));
vi.mock('../helpers/useAuth',()=>({AUTH_QUERY_KEY:['auth'],useAuth:()=>({authState:{type:'authenticated',user:{id:2,email:'seller@example.com',displayName:'Morena',role:'user'}}})}));
import UserSettingsPage from './user-settings';

beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
beforeEach(()=>{vi.clearAllMocks();mocks.getProfile.mockResolvedValue({profile:{id:2,email:'seller@example.com',displayName:'Morena',fullName:null,phone:null,sex:null,senderEmail:null,role:'user'}});mocks.getNotices.mockResolvedValue({notices:[],preferences:{task_overdue:false}});});
afterEach(cleanup);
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
  const overdue=await screen.findByRole('switch',{name:'Una tarea se venció'}) as HTMLInputElement;
  expect(overdue.checked).toBe(false);expect((screen.getByRole('switch',{name:'Un negocio te responde'}) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('switch',{name:'Un negocio te responde'}));
  await waitFor(()=>expect(mocks.saveNotices).toHaveBeenCalled());
  expect(mocks.saveNotices.mock.calls[0][0]).toEqual({action:'preferences',preferences:{task_overdue:false,business_replied:false}});
 });
 it('says when the script is missing and switches the theme',async()=>{
  mount();
  expect(await screen.findByText(/Instalá el script de Hospeda/)).toBeTruthy();
  expect(screen.getByRole('link',{name:'Cómo instalar el script'}).getAttribute('href')).toBe('/userscript');
  fireEvent.click(screen.getByRole('button',{name:'Oscuro'}));expect(mocks.theme.switchToDarkMode).toHaveBeenCalled();
 });
});
