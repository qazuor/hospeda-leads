import React from 'react';
import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {CommercialDetail} from '../endpoints/commercial.schema';
import {CONNECTION_ATTRIBUTE,INSTALLED_ATTRIBUTE,USER_ATTRIBUTE} from '../../userscript/src/announce';
import {USERSCRIPT_VERSION} from '../../userscript/src/version';
import {CONTACT_ARCHIVED_REASON,CONTACT_DNC_REASON,CONTACT_PERMISSION_REASON} from '../helpers/contactChannels';

vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:{type:'authenticated',user:{id:3,email:'owner@example.com',role:'user',displayName:'Ana'}}})}));
vi.mock('../endpoints/settings_GET.schema',()=>({getSettings:vi.fn().mockResolvedValue({templates:[]})}));
type ComposerProps={channel:string;general?:{accountId:string;purpose:string};contextRequired?:boolean;blockReason?:string;contextNotices?:React.ReactNode};
vi.mock('./ContactTemplateDialog',()=>({ContactTemplateDialog:({channel,general,contextRequired,blockReason,contextNotices}:ComposerProps)=><div>{contextNotices}
 <p data-testid="channel">{channel}</p><p data-testid="purpose">{general?.purpose??'loading'}</p><p data-testid="required">{contextRequired?'required':'resolved'}</p><p data-testid="block">{blockReason||'none'}</p></div>}));
import {BusinessContactDialog,INSTAGRAM_MISSING_REASON,businessContactReason} from './BusinessContactDialog';

const html=()=>document.documentElement;
beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
beforeEach(()=>{html().setAttribute(INSTALLED_ATTRIBUTE,USERSCRIPT_VERSION);html().setAttribute(CONNECTION_ATTRIBUTE,'connected');html().setAttribute(USER_ATTRIBUTE,'owner@example.com');});
afterEach(()=>{cleanup();for(const name of [INSTALLED_ATTRIBUTE,CONNECTION_ATTRIBUTE,USER_ATTRIBUTE])html().removeAttribute(name);});

const account={id:'5',code:'H5',nombre:'Hotel Sol',status:'new',telefono:'3447 421180',whatsapp:null,email:'sol@example.com',perfilInstagram:null,doNotContact:false,archivedAt:null,assignedUserEmail:'owner@example.com'};
const detail=(over:{account?:Record<string,unknown>;canModify?:boolean}={})=>({account:{...account,...over.account},contacts:[],canModify:over.canModify??true}) as unknown as CommercialDetail;
const show=(d:CommercialDetail,channel?:'whatsapp'|'instagram'|'email')=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><BusinessContactDialog detail={d} initialChannel={channel} onClose={()=>{}}/></QueryClientProvider></MantineProvider>);

describe('businessContactReason',()=>{
 it('blocks No contactar first, then archived or foreign businesses, and allows the owner',()=>{
  // Arrange / Act / Assert
  expect(businessContactReason({detail:detail({account:{doNotContact:true},canModify:false})})).toBe(CONTACT_DNC_REASON);
  expect(businessContactReason({detail:detail({account:{archivedAt:new Date()},canModify:false})})).toBe(CONTACT_ARCHIVED_REASON);
  expect(businessContactReason({detail:detail({canModify:false})})).toBe(CONTACT_PERMISSION_REASON);
  expect(businessContactReason({detail:detail()})).toBe('');
 });
});

describe('BusinessContactDialog',()=>{
 it('opens the requested channel with the purpose that fits the status',async()=>{
  show(detail({account:{status:'interested'}}),'email');
  expect(screen.getByTestId('channel').textContent).toBe('email');
  await waitFor(()=>expect(screen.getByTestId('purpose').textContent).toBe('resume'));
  expect(screen.getByTestId('block').textContent).toBe('none');
 });
 it('defaults to WhatsApp when the business has a phone',async()=>{
  show(detail());
  expect(screen.getByTestId('channel').textContent).toBe('whatsapp');
  await waitFor(()=>expect(screen.getByTestId('purpose').textContent).toBe('first_contact'));
 });
 it('asks for the Instagram user when the business has none',async()=>{
  show(detail(),'instagram');
  await waitFor(()=>expect(screen.getByTestId('block').textContent).toBe(INSTAGRAM_MISSING_REASON));
  expect(screen.getByTestId('required').textContent).toBe('required');
 });
 it('keeps the user-script gate for WhatsApp only',async()=>{
  html().removeAttribute(INSTALLED_ATTRIBUTE);
  show(detail(),'whatsapp');
  await waitFor(()=>expect(screen.getByTestId('block').textContent).not.toBe('none'));
  cleanup();show(detail(),'email');
  await waitFor(()=>expect(screen.getByTestId('block').textContent).toBe('none'));
 });
 it('passes the No contactar reason so nothing can be prepared',async()=>{
  show(detail({account:{doNotContact:true}}),'email');
  await waitFor(()=>expect(screen.getByTestId('block').textContent).toBe(CONTACT_DNC_REASON));
 });
});
