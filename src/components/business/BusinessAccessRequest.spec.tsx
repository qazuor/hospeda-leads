import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {BusinessAccessRequest,businessAccessCode} from './BusinessAccessRequest';
import {CrmApiError} from '../../helpers/apiClient';

const api=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('../../endpoints/business_requests.schema',async original=>({...await original<typeof import('../../endpoints/business_requests.schema')>(),saveBusinessRequest:api.request}));
const show=(code:'BUSINESS_UNASSIGNED'|'BUSINESS_OTHER_SELLER')=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient()}><BusinessAccessRequest accountId="42" code={code}/></QueryClientProvider></MemoryRouter></MantineProvider>);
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
});
