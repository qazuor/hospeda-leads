import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {BusinessReadOnlyBanner,CLAIM_BUSINESS_LABEL} from './BusinessReadOnlyBanner';
import {CrmApiError} from '../../helpers/apiClient';
import type {CommercialDetail} from '../../endpoints/commercial.schema';

const api=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../../endpoints/business_requests.schema',async original=>({...await original<typeof import('../../endpoints/business_requests.schema')>(),saveBusinessRequest:api.request}));
type Access=NonNullable<CommercialDetail['access']>;
const access=(patch:Partial<Access>={}):Access=>({readOnly:true,unassigned:false,requestKind:'transfer',responsibleIsAdmin:false,handedOverByMe:false,requestPending:false,...patch});
const show=(value:Access,responsibleName:string|null=null)=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient()}><BusinessReadOnlyBanner accountId="42" access={value} responsibleName={responsibleName}/></QueryClientProvider></MemoryRouter></MantineProvider>);
beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation((media:string)=>({matches:false,media,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
afterEach(()=>{cleanup();vi.clearAllMocks();});

describe('BusinessReadOnlyBanner (owner decision 2026-12-19)',()=>{
 it('says the business is another seller\'s, read only, and sends a transfer request once',async()=>{
  api.request.mockResolvedValue({id:'7',status:'pending'});
  show(access());
  expect(screen.getByText('A cargo de otro vendedor')).toBeTruthy();
  expect(document.body.textContent).toContain('solo lectura');
  const button=screen.getByRole('button',{name:CLAIM_BUSINESS_LABEL});
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(()=>expect(api.request).toHaveBeenCalledWith({action:'create',accountId:'42',kind:'transfer',requestKey:expect.any(String)}));
  expect(api.request).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('Pedido enviado. Te avisamos en Inicio cuando responda.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:CLAIM_BUSINESS_LABEL})).toBeNull();
 });
 it('asks to assign an unassigned business',async()=>{
  api.request.mockResolvedValue({id:'8',status:'pending'});
  show(access({unassigned:true,requestKind:'assign'}));
  expect(screen.getByText('Sin responsable')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:CLAIM_BUSINESS_LABEL}));
  await waitFor(()=>expect(api.request.mock.calls[0]![0]).toMatchObject({kind:'assign'}));
 });
 it('names the responsible when the server sends the name (option A, 2026-12-19)',()=>{
  show(access(),'Marta Vendedora');
  expect(screen.getByText('A cargo de Marta Vendedora')).toBeTruthy();
  expect(document.body.textContent).not.toContain('otro vendedor');
 });
 it('falls back to «el admin» without a name and keeps «Sin responsable» and the handed-over title unnamed',()=>{
  show(access({responsibleIsAdmin:true}));
  expect(screen.getByText('A cargo del admin')).toBeTruthy();
  cleanup();
  show(access({unassigned:true,requestKind:'assign'}),'Marta');
  expect(screen.getByText('Sin responsable')).toBeTruthy();
  cleanup();
  show(access({handedOverByMe:true,responsibleIsAdmin:true}),'Admin');
  expect(screen.getByText('Se lo pasaste al admin')).toBeTruthy();
 });
 it('shows the pending state instead of the button when a request already exists',()=>{
  show(access({requestPending:true}));
  expect(screen.queryByRole('button',{name:CLAIM_BUSINESS_LABEL})).toBeNull();
  expect(screen.getByText('Ya lo pediste: un admin lo está revisando.')).toBeTruthy();
 });
 it('shows the pending state when the server answers REQUEST_PENDING',async()=>{
  api.request.mockRejectedValue(new CrmApiError('Ya lo pediste',409,{code:'REQUEST_PENDING'}));
  show(access());
  fireEvent.click(screen.getByRole('button',{name:CLAIM_BUSINESS_LABEL}));
  expect(await screen.findByText('Ya lo pediste: un admin lo está revisando.')).toBeTruthy();
 });
 it('offers no button on a No contactar business and keeps the explanation',()=>{
  show(access({requestKind:null}));
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.body.textContent).toContain('pidió no ser contactado');
 });
 it('keeps what the user did and offers a retry when the request fails',async()=>{
  api.request.mockRejectedValue(new CrmApiError('Sin conexión',500,{}));
  show(access());
  fireEvent.click(screen.getByRole('button',{name:CLAIM_BUSINESS_LABEL}));
  expect(await screen.findByRole('button',{name:'Reintentar'})).toBeTruthy();
  expect(screen.getByText('Sin conexión')).toBeTruthy();
 });
});
