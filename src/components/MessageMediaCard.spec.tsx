import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {ReactElement} from 'react';
import {MessageMediaCard} from './MessageMediaCard';
import {CrmApiError} from '../helpers/apiClient';
import type {MessageMediaView} from '../endpoints/messageMediaMaterial.schema';

const api=vi.hoisted(()=>({post:vi.fn(),success:vi.fn()}));
vi.mock('sonner',()=>({toast:{success:api.success}}));
vi.mock('../endpoints/messageMediaMaterial.schema',async importOriginal=>({...await importOriginal<typeof import('../endpoints/messageMediaMaterial.schema')>(),postMessageMediaMaterial:api.post}));
// The real picker is covered by SalesMaterialPicker.spec: here it is a button that picks one material.
vi.mock('./SalesMaterialPicker',()=>({SalesMaterialPicker:({opened,onPick,busy,error}:{opened:boolean;onPick:(m:{id:string;title:string})=>void;busy:boolean;error?:string})=>opened?<div role="dialog"><button disabled={busy} onClick={()=>onPick({id:'m-2',title:'Otro'})}>pick Otro</button>{error&&<p role="alert">{error}</p>}</div>:null}));
const media=(over:Partial<MessageMediaView>={}):MessageMediaView=>({id:'a',kind:'image',fileName:null,durationSeconds:null,transcribed:false,hasCopy:false,matchSource:'dhash',revision:'r1',material:{id:'m',title:'Flyer 2027',kind:'deliverable',archived:false,versionId:'v-1'},...over});
const unlinked=()=>media({material:null,matchSource:null});
let client=new QueryClient();
const show=(ui:ReactElement)=>render(<MantineProvider><QueryClientProvider client={client}>{ui}</QueryClientProvider></MantineProvider>);
beforeEach(()=>{client=new QueryClient();window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn()}))});
afterEach(()=>{cleanup();vi.clearAllMocks()});
describe('MessageMediaCard',()=>{
 it('shows the material title and an «Abrir material» link to the existing file route',()=>{
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite={false}/>);
  expect(screen.getByText('Flyer 2027')).toBeTruthy();
  expect(screen.getByRole('link',{name:'Abrir material'}).getAttribute('href')).toBe('/_api/sales_materials/file?versionId=v-1&disposition=inline');
  expect(screen.queryByRole('button')).toBeNull();
 });
 it('adds nothing without a material for a read-only viewer (the placeholder text stays); a writer gets «Elegir material»',()=>{
  show(<MessageMediaCard media={unlinked()} admin accountId="7" canWrite={false}/>);
  expect(screen.queryByTestId('message-media-card')).toBeNull();cleanup();
  show(<MessageMediaCard media={unlinked()} admin accountId="7" canWrite/>);
  expect(screen.getByText('Sin material asociado')).toBeTruthy();expect(screen.getByRole('button',{name:'Elegir material'})).toBeTruthy();
 });
 it('never renders a card for audio or for no media; an audio only gets a label',()=>{
  show(<MessageMediaCard media={media({kind:'audio',transcribed:false})} admin accountId="7" canWrite/>);
  expect(screen.queryByTestId('message-media-card')).toBeNull();expect(screen.queryByTestId('audio-transcript-label')).toBeNull();expect(screen.getByTestId('audio-untranscribed-label').textContent).toMatch(/Sin transcribir/);cleanup();
  show(<MessageMediaCard media={media({kind:'audio',transcribed:true,durationSeconds:72})} admin accountId="7" canWrite/>);
  expect(screen.queryByTestId('message-media-card')).toBeNull();expect(screen.getByTestId('audio-transcript-label').textContent).toBe('🎤 Audio 1:12 · transcripto');cleanup();
  show(<MessageMediaCard media={media({kind:'audio',transcribed:true,durationSeconds:null})} admin accountId="7" canWrite/>);expect(screen.getByTestId('audio-transcript-label').textContent).toBe('🎤 Audio · transcripto');cleanup();
  show(<MessageMediaCard media={null} admin accountId="7" canWrite/>);expect(screen.queryByTestId('message-media-card')).toBeNull();
 });
 it('says an archived material is archived and hides «Abrir» from sellers only',()=>{
  const archived=media({material:{id:'m',title:'Viejo',kind:'deliverable',archived:true,versionId:'v-1'}});
  show(<MessageMediaCard media={archived} admin={false} accountId="7" canWrite={false}/>);
  expect(screen.getByText(/Material archivado/)).toBeTruthy();expect(screen.queryByRole('link',{name:'Abrir material'})).toBeNull();cleanup();
  show(<MessageMediaCard media={archived} admin accountId="7" canWrite={false}/>);expect(screen.getByRole('link',{name:'Abrir material'})).toBeTruthy();
 });
 it('«Cambiar material» sends the choice once with the revision it read, even on a double click',async()=>{
  let done:(v:unknown)=>void=()=>{};api.post.mockReturnValue(new Promise(r=>{done=r}));
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Cambiar material'}));
  const pick=screen.getByRole('button',{name:'pick Otro'});fireEvent.click(pick);fireEvent.click(pick);
  expect(api.post).toHaveBeenCalledTimes(1);expect(api.post).toHaveBeenCalledWith({mediaId:'a',materialId:'m-2',revision:'r1'});
  done({revision:'r2',material:{id:'m-2',title:'Otro'}});
  await waitFor(()=>expect(api.success).toHaveBeenCalledWith('Material del mensaje guardado.'));
  expect(screen.queryByRole('dialog')).toBeNull();
 });
 it('keeps the picker open and offers a retry when saving fails',async()=>{
  api.post.mockRejectedValueOnce(new Error('Ese material no está disponible.')).mockResolvedValue({revision:'r2',material:null});
  show(<MessageMediaCard media={unlinked()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Elegir material'}));fireEvent.click(screen.getByRole('button',{name:'pick Otro'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Ese material no está disponible. Podés reintentar.');
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:'pick Otro'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledTimes(2));
 });
 it('«Quitar» sends null',async()=>{
  api.post.mockResolvedValue({revision:'r2',material:null});
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Quitar'}));
  await waitFor(()=>expect(api.post).toHaveBeenCalledWith({mediaId:'a',materialId:null,revision:'r1'}));
 });
 it('on a 409 reloads the queries that feed the card and keeps the picker open for the retry',async()=>{
  const spy=vi.spyOn(client,'invalidateQueries').mockResolvedValue();
  api.post.mockRejectedValueOnce(new CrmApiError('Este mensaje cambió mientras lo mirabas.',409,{code:'MEDIA_CHANGED'}));
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Cambiar material'}));fireEvent.click(screen.getByRole('button',{name:'pick Otro'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Podés reintentar.');
  expect(spy).toHaveBeenCalledWith({queryKey:['business-timeline','7']});expect(spy).toHaveBeenCalledWith({queryKey:['inbox','thread','7']});
  expect(screen.getByRole('dialog')).toBeTruthy();
 });
 it('does not reload anything after a plain failure, and «Guardando…» shows only on the pressed «Quitar»',async()=>{
  const spy=vi.spyOn(client,'invalidateQueries').mockResolvedValue();
  let done:(v:unknown)=>void=()=>{};api.post.mockReturnValueOnce(new Promise(r=>{done=r}));
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Cambiar material'}));fireEvent.click(screen.getByRole('button',{name:'pick Otro'}));
  expect(screen.queryByText('Guardando…')).toBeNull();expect(screen.getByRole('button',{name:'Quitar'})).toBeTruthy();
  done({revision:'r2',material:null});await waitFor(()=>expect(api.success).toHaveBeenCalled());spy.mockClear();
  api.post.mockRejectedValueOnce(new Error('boom'));cleanup();
  show(<MessageMediaCard media={media()} admin={false} accountId="7" canWrite/>);
  fireEvent.click(screen.getByRole('button',{name:'Quitar'}));await screen.findByRole('alert');expect(spy).not.toHaveBeenCalled();
 });
 it('shows a thumbnail of the stored copy through the signed route (never an object key) and opens it larger',async()=>{
  show(<MessageMediaCard media={media({hasCopy:true,material:null,matchSource:null})} admin={false} accountId="7" canWrite={false}/>);
  const thumb=screen.getByTestId('message-media-thumb');
  expect(thumb.querySelector('img')!.getAttribute('src')).toBe('/_api/message_media/view?id=a');
  expect(screen.queryByTestId('message-media-large')).toBeNull();
  fireEvent.click(thumb);
  expect((await screen.findByTestId('message-media-large')).getAttribute('src')).toBe('/_api/message_media/view?id=a');
 });
 it('offers «Asociar material» next to a copy without material, and no thumbnail without a copy or for other kinds',()=>{
  show(<MessageMediaCard media={media({hasCopy:true,material:null,matchSource:null})} admin accountId="7" canWrite/>);
  expect(screen.getByRole('button',{name:'Asociar material'})).toBeTruthy();cleanup();
  show(<MessageMediaCard media={media({hasCopy:false})} admin accountId="7" canWrite/>);expect(screen.queryByTestId('message-media-thumb')).toBeNull();cleanup();
  show(<MessageMediaCard media={media({kind:'document',hasCopy:true})} admin accountId="7" canWrite/>);expect(screen.queryByTestId('message-media-thumb')).toBeNull();
 });
 it('replaces a thumbnail that cannot load with a short notice',()=>{
  show(<MessageMediaCard media={media({hasCopy:true})} admin accountId="7" canWrite/>);
  fireEvent.error(screen.getByTestId('message-media-thumb').querySelector('img')!);
  expect(screen.getByRole('status').textContent).toBe('La copia de la imagen no está disponible.');
 });
});
