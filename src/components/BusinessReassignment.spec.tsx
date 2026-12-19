import React from 'react';
import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {ReassignmentPlan} from '../helpers/businessReassignment';

const {getPreview,execute}=vi.hoisted(()=>({getPreview:vi.fn(),execute:vi.fn()}));
vi.mock('../endpoints/business_reassignment.schema',()=>({getBusinessReassignmentPreview:getPreview,executeBusinessReassignment:execute}));
import {BusinessReassignment,EXCLUDED_STORAGE_KEY} from './BusinessReassignment';

const plan:ReassignmentPlan={fingerprint:'a'.repeat(64),eligibleCount:2,moves:[],unassignedLocked:0,users:[],groups:[{groupId:'10',accountIds:['73','184'],toEmail:'ana@example.com',kind:'together'},{groupId:'11',accountIds:['2065','2070'],toEmail:null,kind:'conflict'}]};
const setup=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><BusinessReassignment/></QueryClientProvider></MantineProvider>);
const sellers=[{email:'ana@example.com',displayName:'Ana'},{email:'bruno@example.com',displayName:'Bruno'}];
beforeEach(()=>{localStorage.clear();getPreview.mockReset();getPreview.mockResolvedValue({...plan,candidates:sellers});execute.mockReset();});afterEach(cleanup);
beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,onchange:null,addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:vi.fn()}));});

describe('BusinessReassignment linked groups',()=>{
 it('shows groups moving together and links conflicting accounts to their business records',async()=>{
  setup();
  expect(await screen.findByText('Negocios vinculados')).toBeTruthy();
  expect(screen.getByText('1 grupos se mueven juntos')).toBeTruthy();
  expect(screen.getByText(/H73 \+ H184/)).toBeTruthy();
  expect(screen.getByRole('link',{name:'H2065'}).getAttribute('href')).toBe('/accounts/2065');
  expect(screen.getByRole('link',{name:'H2070'}).getAttribute('href')).toBe('/accounts/2070');
  expect(screen.getByText('Grupos en conflicto (no se mueven)')).toBeTruthy();
 });
 it('hides the group section when the plan contains no linked accounts',async()=>{
  getPreview.mockResolvedValue({...plan,groups:[],candidates:sellers});setup();
  await screen.findByText('2 negocios nuevos');
  expect(screen.queryByText('Negocios vinculados')).toBeNull();
 });
});

describe('BusinessReassignment seller selection',()=>{
 const withMoves={...plan,moves:[{accountId:'1',fromEmail:null,toEmail:'ana@example.com',groupId:null}],candidates:sellers};
 it('checks every seller by default and requests the preview without a selection',async()=>{
  getPreview.mockResolvedValue(withMoves);setup();
  expect((await screen.findByRole('checkbox',{name:/Ana/})as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole('checkbox',{name:/Bruno/})as HTMLInputElement).checked).toBe(true);
  expect(getPreview).toHaveBeenCalledWith(undefined);
 });
 it('re-requests the preview with the selected sellers and remembers the excluded ones',async()=>{
  getPreview.mockResolvedValue(withMoves);setup();
  fireEvent.click(await screen.findByRole('checkbox',{name:/Bruno/}));
  await waitFor(()=>expect(getPreview).toHaveBeenLastCalledWith(['ana@example.com']));
  expect(JSON.parse(localStorage.getItem(EXCLUDED_STORAGE_KEY)!)).toEqual(['bruno@example.com']);
 });
 it('applies stored exclusions, ignoring emails that are no longer candidates',async()=>{
  localStorage.setItem(EXCLUDED_STORAGE_KEY,JSON.stringify(['bruno@example.com','gone@example.com']));getPreview.mockResolvedValue(withMoves);setup();
  await waitFor(()=>expect(getPreview).toHaveBeenLastCalledWith(['ana@example.com']));
  expect((screen.getByRole('checkbox',{name:/Bruno/})as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole('checkbox',{name:/Ana/})as HTMLInputElement).checked).toBe(true);
 });
 it('explains and disables execute when no seller is selected',async()=>{
  getPreview.mockResolvedValue(withMoves);setup();
  fireEvent.click(await screen.findByRole('checkbox',{name:/Ana/}));fireEvent.click(screen.getByRole('checkbox',{name:/Bruno/}));
  expect(await screen.findByText('Elegí al menos un vendedor para ver el reparto.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Revisar y ejecutar/})).toBeNull();
 });
});
