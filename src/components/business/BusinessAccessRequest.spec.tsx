import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {BusinessAccessRequest,businessAccessAccountId,businessAccessCode,businessAccessFacts,businessAccessRequestKind,type BusinessAccessFacts,type BusinessRequestKind} from './BusinessAccessRequest';
import {CrmApiError} from '../../helpers/apiClient';

const api=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../../endpoints/business_requests.schema',async original=>({...await original<typeof import('../../endpoints/business_requests.schema')>(),saveBusinessRequest:api.request}));
const show=(code:'BUSINESS_UNASSIGNED'|'BUSINESS_OTHER_SELLER',requestKind?:BusinessRequestKind)=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient()}><BusinessAccessRequest accountId="42" code={code} requestKind={requestKind}/></QueryClientProvider></MemoryRouter></MantineProvider>);
beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation((media:string)=>({matches:false,media,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
afterEach(()=>{cleanup();vi.clearAllMocks();});

describe('BusinessAccessRequest (smoke 2)',()=>{
 it('reads the 403 code of the record load',()=>{
  expect(businessAccessCode({error:new CrmApiError('x',403,{code:'BUSINESS_UNASSIGNED'})})).toBe('BUSINESS_UNASSIGNED');
  expect(businessAccessCode({error:new CrmApiError('x',403,{code:'DO_NOT_CONTACT_READ_ONLY'})})).toBeNull();
  expect(businessAccessCode({error:new Error('x')})).toBeNull();
 });
 it('says «Sin responsable» and asks to be assigned, not «a cargo de otro vendedor»',async()=>{
  // Arrange
  api.request.mockResolvedValue({id:'7',status:'pending'});
  show('BUSINESS_UNASSIGNED');
  expect(screen.getByText('Sin responsable')).toBeTruthy();
  expect(document.body.textContent).not.toContain('otro vendedor');
  // Act
  fireEvent.click(screen.getByRole('button',{name:'Pedir que me lo asignen'}));
  // Assert
  await waitFor(()=>expect(api.request).toHaveBeenCalledWith({action:'create',accountId:'42',kind:'assign',requestKey:expect.any(String)}));
  expect(await screen.findByText('Pedido enviado. Te avisamos en Inicio cuando responda.')).toBeTruthy();
 });
 it('offers «Pedir que me lo pasen» for another seller\'s business and handles a pending request',async()=>{
  api.request.mockRejectedValue(new CrmApiError('Ya lo pediste',409,{code:'REQUEST_PENDING'}));
  show('BUSINESS_OTHER_SELLER');
  fireEvent.click(screen.getByRole('button',{name:'Pedir que me lo pasen'}));
  expect(await screen.findByText('Ya lo pediste: un admin lo está revisando.')).toBeTruthy();
  expect(api.request.mock.calls[0]![0]).toMatchObject({kind:'transfer'});
 });
 it('reads the request kind the server expects from the 403 body',()=>{
  expect(businessAccessRequestKind({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER',requestKind:'assign'})})).toBe('assign');
  expect(businessAccessRequestKind({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER',requestKind:null})})).toBeNull();
  expect(businessAccessRequestKind({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER'})})).toBeUndefined();
 });
 it('reads the business of the 403 (the merge target), ignoring anything that is not an id',()=>{
  expect(businessAccessAccountId({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER',accountId:'77'})})).toBe('77');
  expect(businessAccessAccountId({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER',accountId:'x'})})).toBeUndefined();
 });
 it('asks to assign an archived business of another seller, as the server expects',async()=>{
  api.request.mockResolvedValue({id:'8',status:'pending'});
  show('BUSINESS_OTHER_SELLER','assign');
  fireEvent.click(screen.getByRole('button',{name:'Pedir que me lo asignen'}));
  await waitFor(()=>expect(api.request.mock.calls[0]![0]).toMatchObject({kind:'assign'}));
 });
 it('asks to assign a referred business left without responsible',async()=>{
  api.request.mockResolvedValue({id:'9',status:'pending'});
  show('BUSINESS_UNASSIGNED','assign');
  fireEvent.click(screen.getByRole('button',{name:'Pedir que me lo asignen'}));
  await waitFor(()=>expect(api.request.mock.calls[0]![0]).toMatchObject({kind:'assign'}));
 });
 it('offers no request for a No contactar business',()=>{
  show('BUSINESS_OTHER_SELLER',null);
  expect(screen.getByText('Este negocio pidió no ser contactado, así que no se puede pedir.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Pedir/})).toBeNull();
 });
 it('treats a changed business as final: no «Reintentar»',async()=>{
  api.request.mockRejectedValue(new CrmApiError('El negocio cambió de responsable. Volvé a buscarlo.',409,{code:'REQUEST_KIND_CHANGED'}));
  show('BUSINESS_OTHER_SELLER','transfer');
  fireEvent.click(screen.getByRole('button',{name:'Pedir que me lo pasen'}));
  expect(await screen.findByText('El negocio cambió de responsable. Volvé a buscarlo.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Reintentar'})).toBeNull();
 });
});

describe('BusinessAccessRequest facts (smoke 3 m4/m7)',()=>{
 const showFacts=(facts:BusinessAccessFacts)=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient()}><BusinessAccessRequest accountId="42" code="BUSINESS_OTHER_SELLER" requestKind="transfer" facts={facts}/></QueryClientProvider></MemoryRouter></MantineProvider>);
 it('reads the facts of the 403 body',()=>{
  expect(businessAccessFacts({error:new CrmApiError('x',403,{code:'BUSINESS_OTHER_SELLER',handedOverByMe:true,responsibleIsAdmin:true,requestPending:false})})).toEqual({responsibleIsAdmin:true,handedOverByMe:true,requestPending:false});
  expect(businessAccessFacts({error:new Error('x')})).toEqual({responsibleIsAdmin:false,handedOverByMe:false,requestPending:false});
 });
 it('tells the seller she passed it to the admin, never «otro vendedor»',()=>{
  showFacts({responsibleIsAdmin:true,handedOverByMe:true,requestPending:false});
  expect(screen.getByText('Se lo pasaste al admin')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Pedir que me lo devuelvan'})).toBeTruthy();
  expect(document.body.textContent).not.toContain('otro vendedor');
 });
 it('says «A cargo del admin» for any admin-owned business',()=>{
  showFacts({responsibleIsAdmin:true,handedOverByMe:false,requestPending:false});
  expect(screen.getByText('A cargo del admin')).toBeTruthy();
  expect(document.body.textContent).not.toContain('otro vendedor');
 });
 it('shows «Ya lo pediste» upfront when a request is pending, without a request button',()=>{
  showFacts({responsibleIsAdmin:false,handedOverByMe:false,requestPending:true});
  expect(screen.getByText('Ya lo pediste: un admin lo está revisando.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Pedir que me lo/})).toBeNull();
 });
});

