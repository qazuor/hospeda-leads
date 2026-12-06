import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {SalesMaterialList} from '../endpoints/salesMaterials.schema';
import {SalesMaterialPanel} from './SalesMaterialPanel';

// Spec 114 §6.3: «Calcular huellas» runs the backfill once, blocks a double click and reports the outcome.
const api=vi.hoisted(()=>({list:vi.fn(),run:vi.fn(),success:vi.fn(),warning:vi.fn()}));
vi.mock('sonner',()=>({toast:{success:api.success,warning:api.warning}}));
vi.mock('../endpoints/salesMaterials.schema',async importOriginal=>({...await importOriginal<typeof import('../endpoints/salesMaterials.schema')>(),getSalesMaterials:api.list}));
vi.mock('../helpers/materialDhash',()=>({runDhashBackfill:api.run}));
const data=(storageConfigured:boolean):SalesMaterialList=>({materials:[],truncated:false,categories:[],limits:{maxUploadBytes:524288000,maxCoverBytes:1048576,storageConfigured,maxEmailAttachmentBytes:10485760}});
beforeEach(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn()}));Element.prototype.scrollIntoView=vi.fn();globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}} as unknown as typeof ResizeObserver;});
afterEach(()=>{cleanup();vi.clearAllMocks()});
const setup=(admin=true)=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><SalesMaterialPanel admin={admin}/></QueryClientProvider></MemoryRouter></MantineProvider>);
describe('SalesMaterialPanel «Calcular huellas» (spec 114)',()=>{
 it('is only for admins with storage configured',async()=>{
  api.list.mockResolvedValue(data(true));setup(false);
  await waitFor(()=>expect(api.list).toHaveBeenCalled());
  expect(screen.queryByRole('button',{name:/Calcular huellas/})).toBeNull();cleanup();
  api.list.mockResolvedValue(data(false));setup();
  await screen.findByRole('button',{name:'Subir material'});
  expect(screen.queryByRole('button',{name:/Calcular huellas/})).toBeNull();
 });
 it('runs once on a double click and reports how many were calculated',async()=>{
  api.list.mockResolvedValue(data(true));
  let finish:(r:unknown)=>void=()=>{};api.run.mockReturnValue(new Promise(resolve=>{finish=resolve}));
  setup();
  const button=await screen.findByRole('button',{name:/Calcular huellas/});
  fireEvent.click(button);fireEvent.click(button);
  expect(api.run).toHaveBeenCalledTimes(1);
  finish({saved:3,failed:0,remaining:0,stopped:false});
  await waitFor(()=>expect(api.success).toHaveBeenCalledWith('Se calcularon 3 huellas.'));
 });
 it('warns with the failed count and keeps going when some images cannot be read',async()=>{
  api.list.mockResolvedValue(data(true));api.run.mockResolvedValue({saved:1,failed:2,remaining:2,stopped:false});
  setup();fireEvent.click(await screen.findByRole('button',{name:/Calcular huellas/}));
  await waitFor(()=>expect(api.warning).toHaveBeenCalled());
  expect(api.warning.mock.calls[0]![0]).toContain('2 imágenes no se pudieron leer');
 });
});
