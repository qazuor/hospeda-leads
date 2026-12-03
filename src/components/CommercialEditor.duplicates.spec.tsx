import React from 'react';
import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import type {Account,CommercialDetail} from '../endpoints/commercial.schema';
import {CrmApiError} from '../helpers/apiClient';
import {EDIT_DNC_DUPLICATE_MESSAGE} from '../helpers/businessDuplicateMatch';

const mocks=vi.hoisted(()=>({save:vi.fn(),success:vi.fn(),role:'user' as 'user'|'admin'}));
vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:{type:'authenticated',user:{id:1,email:'ana@example.com',displayName:'Ana',role:mocks.role}}})}));
vi.mock('../endpoints/settings_GET.schema',()=>({getSettings:async()=>({types:['Alojamiento'],subtypes:[],users:[],contactPositions:[],contactChannels:[],cities:[{id:'1',name:'Colón'}]})}));
vi.mock('../endpoints/commercial.schema',()=>({saveCommercial:mocks.save}));
vi.mock('../helpers/crmFeedback',()=>({crmSuccess:mocks.success}));
import {CommercialEditor} from './CommercialEditor';

beforeAll(()=>{
 window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));
 globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
});
beforeEach(()=>{mocks.save.mockReset();mocks.success.mockReset();mocks.role='user';});
afterEach(cleanup);

const account={id:'7',nombre:'Hotel Sol',ciudad:'Colón',tipo:'Alojamiento',subtipo:null,classifications:[{tipo:'Alojamiento',subtipo:null}],assignedUserEmail:'ana@example.com'} as unknown as Account;
const detail={account,contacts:[],users:[],canEditContactData:true} as unknown as CommercialDetail;
const theirs={id:'12',code:'H12',name:'Posada Río',city:'Colón',relation:'other',score:100,reason:'phone',nameMatch:false,doNotContact:false,via:'business'};
const WARN='“Posada Río” (H12, Colón) tiene el mismo teléfono. Si son negocios distintos, podés guardarlo igual: un admin lo va a revisar en Duplicados.';
const open=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><CommercialEditor target={{kind:'account',item:account}} detail={detail} onClose={()=>{}}/></MemoryRouter></QueryClientProvider></MantineProvider>);
const typePhone=(value:string)=>fireEvent.change(screen.getByLabelText('Teléfono fijo'),{target:{value}});

describe('business editor duplicate warning (owner decision «opción 4»)',()=>{
 it('lists the matches to a seller and saves anyway with «Guardar igual»',async()=>{
  // Arrange
  mocks.save.mockRejectedValueOnce(new CrmApiError(WARN,409,{code:'DUPLICATE_BLOCKED',candidates:[theirs],requestable:false,confirmable:true})).mockResolvedValueOnce({id:'7'});
  open();typePhone('3447 400100');
  // Act
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  // Assert: the message, the neutral list and the confirmation
  expect(await screen.findByText(WARN)).toBeTruthy();
  const list=screen.getByRole('note',{name:'Negocios con el mismo dato'});
  expect(list.textContent).toContain('Coincide con 1 negocio');
  expect(list.textContent).toContain('Posada Río H12 · Colón · a cargo de otro vendedor · Mismo teléfono');
  fireEvent.click(screen.getByRole('button',{name:'Guardar igual'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(mocks.save.mock.calls[0]![0]).not.toHaveProperty('confirmDuplicate');
  expect(mocks.save.mock.calls[1]![0]).toMatchObject({confirmDuplicate:true,telefono:'3447 400100'});
 });
 it('changing the data drops the confirmation',async()=>{
  mocks.save.mockRejectedValueOnce(new CrmApiError(WARN,409,{code:'DUPLICATE_BLOCKED',candidates:[theirs],requestable:false,confirmable:true}));
  open();typePhone('3447 400100');
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await screen.findByRole('button',{name:'Guardar igual'});
  typePhone('3447 400101');
  expect(screen.getByRole('button',{name:'Guardar cambios'})).toBeTruthy();
  expect(screen.queryByRole('note',{name:'Negocios con el mismo dato'})).toBeNull();
 });
 it('never offers «Guardar igual» to a seller for a No contactar match',async()=>{
  mocks.save.mockRejectedValueOnce(new CrmApiError(EDIT_DNC_DUPLICATE_MESSAGE,409,{code:'DUPLICATE_BLOCKED',candidates:[{...theirs,doNotContact:true}],requestable:false,confirmable:false}));
  open();typePhone('3447 400100');
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  expect(await screen.findByText(EDIT_DNC_DUPLICATE_MESSAGE)).toBeTruthy();
  expect(screen.getByRole('note',{name:'Negocios con el mismo dato'}).textContent).toContain('No contactar');
  expect(screen.queryByRole('button',{name:'Guardar igual'})).toBeNull();
 });
 it('lets an admin confirm a No contactar match',async()=>{
  mocks.role='admin';
  mocks.save.mockRejectedValueOnce(new CrmApiError('“Posada Río” (H12, Colón) pidió no ser contactado y tiene el mismo teléfono. Guardalo igual solo si son negocios distintos.',409,{code:'DUPLICATE_BLOCKED',candidates:[{...theirs,doNotContact:true,ownerName:'Lucía'}],requestable:false,confirmable:true})).mockResolvedValueOnce({id:'7'});
  open();typePhone('3447 400100');
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  expect((await screen.findByRole('note',{name:'Negocios con el mismo dato'})).textContent).toContain('a cargo de Lucía');
  fireEvent.click(screen.getByRole('button',{name:'Guardar igual'}));
  await waitFor(()=>expect(mocks.save.mock.calls[1]?.[0]).toMatchObject({confirmDuplicate:true}));
 });
});
