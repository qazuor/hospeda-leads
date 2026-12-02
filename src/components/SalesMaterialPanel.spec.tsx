import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {MemoryRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {SalesMaterial,SalesMaterialList} from '../endpoints/salesMaterials.schema';
import {SalesMaterialPanel} from './SalesMaterialPanel';
import {failedAutoCoverIds} from '../helpers/salesMaterialAutoCover';

const api=vi.hoisted(()=>({list:vi.fn(),post:vi.fn(),missing:vi.fn(),success:vi.fn(),warning:vi.fn()}));
vi.mock('sonner',()=>({toast:{success:api.success,warning:api.warning}}));
vi.mock('../helpers/salesMaterialAutoCover',async importOriginal=>({...await importOriginal<typeof import('../helpers/salesMaterialAutoCover')>(),saveMissingAutoCover:api.missing}));
vi.mock('../endpoints/salesMaterials.schema',async importOriginal=>({...await importOriginal<typeof import('../endpoints/salesMaterials.schema')>(),getSalesMaterials:api.list,postSalesMaterial:api.post}));
const version={id:'v-2',version:2,url:null,fileName:'folleto.pdf',mimeType:'application/pdf',byteSize:2048,actorEmail:'admin@example.com',createdAt:new Date('2026-10-20T12:00:00Z')};
const material=(over:Partial<SalesMaterial>={}):SalesMaterial=>({id:'m-1',title:'Folleto de tarifas',description:'Precios 2027',kind:'deliverable',source:'file',status:'active',openDirect:false,archivedAt:null,archivedByEmail:null,revision:3,createdByEmail:'admin@example.com',createdAt:new Date(),updatedAt:new Date(),verticals:[],hasCover:false,coverSource:null,categories:[{id:'1',name:'Folletos',active:true}],currentVersion:version,...over});
const data=(materials:SalesMaterial[],storageConfigured=true):SalesMaterialList=>({materials,truncated:false,categories:[{id:'1',name:'Folletos',active:true},{id:'2',name:'Videos',active:true}],limits:{maxUploadBytes:524288000,maxCoverBytes:1048576,storageConfigured,maxEmailAttachmentBytes:10485760}});
beforeEach(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener:vi.fn(),removeEventListener:vi.fn(),addListener:vi.fn(),removeListener:vi.fn()}));Element.prototype.scrollIntoView=vi.fn();globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
// jsdom decodes no media: the backfill would skip every video without this.
beforeEach(()=>{vi.spyOn(HTMLMediaElement.prototype,'canPlayType').mockReturnValue('maybe');});
afterEach(()=>{cleanup();vi.clearAllMocks();failedAutoCoverIds.clear()});
const setup=(admin:boolean,selectedId?:string)=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><SalesMaterialPanel admin={admin} selectedId={selectedId}/></QueryClientProvider></MemoryRouter></MantineProvider>);
describe('SalesMaterialPanel',()=>{
 it('lets a seller open and download the current version without administration actions',async()=>{
  api.list.mockResolvedValue(data([material(),material({id:'m-2',title:'Guía interna',kind:'internal',source:'url',currentVersion:{...version,id:'v-9',url:'https://example.com/guia',fileName:null,mimeType:null,byteSize:null}})]));
  setup(false,'m-2');
  const card=await screen.findByRole('article',{name:'Folleto de tarifas'});
  expect(within(card).getByText('Entregable')).toBeTruthy();expect(within(card).getByText('Folletos')).toBeTruthy();expect(within(card).getByText(/folleto\.pdf · 2 KB · versión 2/)).toBeTruthy();
  expect(within(card).getByRole('link',{name:'Ver'}).getAttribute('href')).toBe('/_api/sales_materials/file?versionId=v-2&disposition=inline');
  fireEvent.click(within(card).getByRole('button',{name:'Más acciones de «Folleto de tarifas»'}));const items=await screen.findAllByRole('menuitem');
  expect(items.map(i=>i.textContent)).toEqual(['Descargar']);expect(items[0].getAttribute('href')).toBe('/_api/sales_materials/file?versionId=v-2&disposition=attachment');
  const internal=screen.getByRole('article',{name:'Guía interna'});expect(within(internal).getByText('Uso interno')).toBeTruthy();expect(within(internal).getByText('Uso interno, no se manda.')).toBeTruthy();
  expect(within(internal).getByRole('link',{name:'Ver'})).toBeTruthy();expect(internal.getAttribute('data-selected')).toBe('true');
  for(const name of ['Subir material','Editar','Ocultar a vendedores','Reemplazar archivo','Generar portadas faltantes (1)'])expect(screen.queryByRole('button',{name})).toBeNull();
  expect(screen.queryByLabelText('Archivados')).toBeNull();
  expect(api.list).toHaveBeenCalledWith({search:'',categoryIds:undefined,kind:undefined,includeArchived:false});
 });
 it('splits deliverable and internal material into sections, the kind filter keeps one, and sellers never see an internal note',async()=>{
  api.list.mockResolvedValue(data([material({internalNote:'Precio negociable'}),material({id:'m-2',title:'Guía interna',kind:'internal'})]));
  setup(false);
  const deliverable=await screen.findByRole('heading',{name:'Para mandar a los negocios'});const internal=screen.getByRole('heading',{name:'Uso interno · no se manda'});
  expect(deliverable.closest('section')?.contains(screen.getByRole('article',{name:'Folleto de tarifas'}))).toBe(true);
  expect(internal.closest('section')?.contains(screen.getByRole('article',{name:'Guía interna'}))).toBe(true);
  expect(screen.queryByText(/Precio negociable/)).toBeNull();
  fireEvent.click(screen.getByLabelText('Internos'));
  await waitFor(()=>expect(screen.queryByRole('heading',{name:'Para mandar a los negocios'})).toBeNull());
  expect(screen.getByRole('heading',{name:'Uso interno · no se manda'})).toBeTruthy();
 });
 it('shows the internal note to admins',async()=>{
  api.list.mockResolvedValue(data([material({internalNote:'Precio negociable'})]));
  setup(true);
  const card=await screen.findByRole('article',{name:'Folleto de tarifas'});expect(within(card).getByText(/Precio negociable/)).toBeTruthy();expect(within(card).getByText('Nota interna')).toBeTruthy();
 });
 it('shows administration actions to admins and archives once with the current revision',async()=>{
  api.list.mockResolvedValue(data([material()]));let release!:()=>void;api.post.mockImplementation(()=>new Promise(resolve=>{release=()=>resolve({ok:true,revision:4})}));
  setup(true);
  expect(await screen.findByRole('button',{name:'Subir material'})).toBeTruthy();expect(screen.getByLabelText('Ocultos')).toBeTruthy();
  await screen.findByRole('article',{name:'Folleto de tarifas'});
  const openMenu=async()=>{fireEvent.click(screen.getByRole('button',{name:'Más acciones de «Folleto de tarifas»'}));return screen.findAllByRole('menuitem');};
  const archive=(await openMenu()).find(i=>i.textContent==='Ocultar a vendedores')!;fireEvent.click(archive);fireEvent.click(archive);
  await waitFor(()=>expect(screen.getByText('Archivando material…')).toBeTruthy());
  // While it runs, the other actions are blocked (the menu items too: see SalesMaterialCard.spec).
  expect((screen.getByRole('button',{name:'Subir material'}) as HTMLButtonElement).disabled).toBe(true);
  release();await waitFor(()=>expect(api.success).toHaveBeenCalledWith('«Folleto de tarifas» quedó archivado. No se borró nada.'));
  expect(api.post).toHaveBeenCalledTimes(1);expect(api.post.mock.calls[0][0]).toEqual({action:'archive',id:'m-1',revision:3});
 });
 it('warns when storage is not configured and disables file links',async()=>{
  api.list.mockResolvedValue(data([material()],false));setup(false);
  // Smoke N20: sellers get a plain note, never the server setup (R2 variables).
  expect(await screen.findByText('Por ahora los archivos no se pueden abrir. Los enlaces externos siguen funcionando.')).toBeTruthy();
  expect(screen.queryByText(/R2|Almacenamiento no configurado/)).toBeNull();
  expect(screen.queryByRole('link',{name:'Ver'})).toBeNull();expect((screen.getByRole('button',{name:'Ver'}) as HTMLButtonElement).disabled).toBe(true);
 });
 it('explains the empty list differently for sellers and admins',async()=>{
  api.list.mockResolvedValue(data([]));setup(false);expect(await screen.findByText(/Lo carga un administrador/)).toBeTruthy();cleanup();
  setup(true);expect(await screen.findByText(/Usá «Subir material» para subir el primero/)).toBeTruthy();
 });
 it('switches to the compact list, keeps the shared actions and remembers the view',async()=>{
  localStorage.clear();api.list.mockResolvedValue(data([material({internalNote:'Margen aprobado'})]));setup(true);
  fireEvent.click(await screen.findByLabelText('Lista'));const card=screen.getByRole('article',{name:'Folleto de tarifas'});
  expect(card.getAttribute('data-view')).toBe('list');expect(localStorage.getItem('crm-sales-material-view-v1')).toBe('list');
  expect(within(card).getByRole('link',{name:'Ver'})).toBeTruthy();expect(within(card).getByRole('button',{name:'Más acciones de «Folleto de tarifas»'})).toBeTruthy();expect(within(card).getByText(/Nota interna/)).toBeTruthy();
  cleanup();setup(true);await screen.findByRole('article',{name:'Folleto de tarifas'});expect(screen.getByRole('article',{name:'Folleto de tarifas'}).getAttribute('data-view')).toBe('list');
 });
 it('sends the filters to the API',async()=>{
  api.list.mockResolvedValue(data([]));setup(true);await screen.findByRole('button',{name:'Subir material'});
  fireEvent.click(screen.getByLabelText('Internos'));
  fireEvent.click(screen.getByLabelText('Categorías',{selector:'input'}));fireEvent.click(await screen.findByRole('option',{name:'Folletos',hidden:true}));
  fireEvent.click(screen.getByLabelText('Categorías',{selector:'input'}));fireEvent.click(await screen.findByRole('option',{name:'Videos',hidden:true}));
  await waitFor(()=>expect(api.list).toHaveBeenLastCalledWith({search:'',categoryIds:['1','2'],kind:'internal',includeArchived:false}));
 });
 it('previews images, PDF, video and audio inline and keeps Descargar; office files and links have no preview',async()=>{
  const v=(id:string,fileName:string,mimeType:string)=>({...version,id,fileName,mimeType});
  api.list.mockResolvedValue(data([material({currentVersion:v('v-pdf','f.pdf','application/pdf')}),material({id:'m-img',title:'Foto',currentVersion:v('v-img','f.jpg','image/jpeg')}),material({id:'m-vid',title:'Video',currentVersion:v('v-vid','f.mp4','video/mp4')}),material({id:'m-aud',title:'Audio',currentVersion:v('v-aud','f.mp3','audio/mpeg')}),material({id:'m-doc',title:'Planilla',currentVersion:v('v-doc','f.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')})]));
  setup(false);
  const card=await screen.findByRole('article',{name:'Folleto de tarifas'});
  expect(within(screen.getByRole('article',{name:'Planilla'})).queryByRole('button',{name:/Vista previa/})).toBeNull();
  fireEvent.click(within(card).getByRole('button',{name:'Vista previa de «Folleto de tarifas»'}));
  const dialog=await screen.findByRole('dialog');
  expect(within(dialog).getByTitle('PDF: Folleto de tarifas').getAttribute('src')).toBe('/_api/sales_materials/file?versionId=v-pdf&disposition=inline');
  expect(within(dialog).getByRole('link',{name:'Descargar'}).getAttribute('href')).toBe('/_api/sales_materials/file?versionId=v-pdf&disposition=attachment');
  expect(within(dialog).getByText('Precios 2027')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button',{name:'Cerrar'}));await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(within(screen.getByRole('article',{name:'Foto'})).getByRole('button',{name:'Vista previa de «Foto»'}));
  expect((await screen.findByRole('img',{name:'Foto'})).getAttribute('src')).toBe('/_api/sales_materials/file?versionId=v-img&disposition=inline');
 });
 it('hides the preview when storage is not configured',async()=>{
  api.list.mockResolvedValue(data([material()],false));setup(false);await screen.findByRole('article',{name:'Folleto de tarifas'});
  expect(screen.queryByRole('button',{name:/Vista previa/})).toBeNull();
 });
 it('warns when the listing was truncated',async()=>{
  api.list.mockResolvedValue({...data([material()]),truncated:true});setup(false);
  expect((await screen.findByRole('note')).textContent).toContain('Hay más material del que se muestra');
 });
 it('groups the list by category in collapsible sections with a count, «Sin categoría» last and multi-category material under each',async()=>{
  const both=[{id:'1',name:'Folletos',active:true},{id:'2',name:'Videos',active:true}];
  api.list.mockResolvedValue(data([material({id:'m-a',title:'Sin cat',categories:[]}),material({id:'m-b',title:'Promo',categories:both}),material({id:'m-c',title:'Spot',categories:[both[1]]})]));
  setup(false,'m-b');
  const titles=(await screen.findAllByRole('heading',{level:2})).map(h=>h.textContent);
  expect(titles).toEqual(['Para mandar a los negocios','Folletos1','Videos2','Sin categoría1']);
  expect(screen.getAllByRole('article',{name:'Promo'})).toHaveLength(2);expect(document.querySelectorAll('#material-m-b')).toHaveLength(1);
  const videos=screen.getByRole('button',{name:'Videos 2'});expect(videos.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(videos);expect(videos.getAttribute('aria-expanded')).toBe('false');expect(screen.queryByRole('article',{name:'Spot'})).toBeNull();
  fireEvent.click(videos);expect(screen.getByRole('article',{name:'Spot'})).toBeTruthy();
 });
 it('with a category filter shows only its sections; format and «Archivados» filter the list; «Limpiar filtros» resets everything',async()=>{
  const both=[{id:'1',name:'Folletos',active:true},{id:'2',name:'Videos',active:true}];
  const video={...version,id:'v-vid',fileName:'spot.mp4',mimeType:'video/mp4'};
  api.list.mockImplementation(async(q:{status?:'archived';categoryIds?:string[]})=>data(q.status==='archived'?[material({id:'m-x',title:'Viejo',status:'archived',archivedAt:new Date()}),material({id:'m-y',title:'Vigente'})]:q.categoryIds?[material({id:'m-b',title:'Promo',categories:both})]:[material({id:'m-b',title:'Promo',categories:both}),material({id:'m-c',title:'Spot',categories:[both[1]],currentVersion:video})]));
  setup(true);await screen.findByRole('article',{name:'Spot'});
  expect(screen.queryByRole('button',{name:'Limpiar filtros'})).toBeNull();
  fireEvent.change(screen.getByLabelText('Formato'),{target:{value:'video'}});
  expect(screen.queryByRole('article',{name:'Promo'})).toBeNull();expect(screen.getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['Para mandar a los negocios','Videos1']);
  fireEvent.click(screen.getByRole('button',{name:'Limpiar filtros'}));
  await waitFor(()=>expect(screen.getAllByRole('article',{name:'Promo'})).toHaveLength(2));expect(screen.queryByRole('button',{name:'Limpiar filtros'})).toBeNull();
  fireEvent.click(screen.getByLabelText('Categorías',{selector:'input'}));fireEvent.click(await screen.findByRole('option',{name:'Videos',hidden:true}));
  await waitFor(()=>expect(screen.getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['Para mandar a los negocios','Videos1']));
  fireEvent.click(screen.getByRole('button',{name:'Limpiar filtros'}));
  fireEvent.click(screen.getByLabelText('Ocultos'));
  await screen.findByRole('article',{name:'Viejo'});expect(screen.queryByRole('article',{name:'Vigente'})).toBeNull();
  expect(api.list).toHaveBeenLastCalledWith({search:'',categoryIds:undefined,kind:undefined,includeArchived:false,status:'archived'});
  fireEvent.click(screen.getByRole('button',{name:'Limpiar filtros'}));
  await waitFor(()=>expect(api.list).toHaveBeenLastCalledWith({search:'',categoryIds:undefined,kind:undefined,includeArchived:false}));
 });
 it('lets admins generate the missing covers one by one and reports failures without blocking',async()=>{
  const video={...version,id:'v-vid',fileName:'spot.mp4',mimeType:'video/mp4'};
  api.list.mockResolvedValue(data([material(),material({id:'m-2',title:'Spot',currentVersion:video}),material({id:'m-3',title:'Con tapa',hasCover:true,coverSource:'manual'}),material({id:'m-4',title:'Foto chica',currentVersion:{...version,id:'v-img',fileName:'f.jpg',mimeType:'image/jpeg',byteSize:2048}})]));
  let release!:()=>void;api.missing.mockImplementationOnce(()=>new Promise(resolve=>{release=()=>resolve({ok:true})})).mockResolvedValueOnce({ok:false});
  setup(true);
  const button=await screen.findByRole('button',{name:'Generar portadas faltantes (2)'});fireEvent.click(button);fireEvent.click(button);
  expect(await screen.findByText('Generando portadas… 1 de 2')).toBeTruthy();expect((screen.getByRole('button',{name:'Subir material'}) as HTMLButtonElement).disabled).toBe(true);
  release();
  await waitFor(()=>expect(api.warning).toHaveBeenCalledWith('Se generó 1 portada. 1 material no se pudo procesar y muestra el dibujo de su formato.',{duration:10000}));expect(api.success).not.toHaveBeenCalled();
  expect(api.missing).toHaveBeenCalledTimes(2);expect(api.missing.mock.calls.map(c=>c[0].material.id)).toEqual(['m-1','m-2']);
 });
 it('spec 102: at the per-minute limit of link previews the run stops, says to retry in a minute and keeps the rest pending',async()=>{
  const link=(id:string)=>material({id,title:'Enlace '+id,source:'url',currentVersion:{...version,id:'v-'+id,url:'https://example.com/'+id,fileName:null,mimeType:null,byteSize:null}});
  api.list.mockResolvedValue(data([link('l-1'),link('l-2'),link('l-3')]));
  api.missing.mockResolvedValueOnce({ok:true}).mockResolvedValueOnce({ok:false,rateLimited:true,error:'Esperá un minuto.'});
  setup(true);
  fireEvent.click(await screen.findByRole('button',{name:'Generar portadas faltantes (3)'}));
  await waitFor(()=>expect(api.warning).toHaveBeenCalledWith('Se generó 1 portada. Llegamos al límite de portadas de enlaces por minuto: esperá un minuto y tocá de nuevo «Generar portadas faltantes» para seguir con el resto.',{duration:10000}));
  expect(api.missing).toHaveBeenCalledTimes(2);expect(failedAutoCoverIds.has('l-2')).toBe(false);expect(failedAutoCoverIds.has('l-3')).toBe(false);
 });
 it('«Detener» and leaving the page abort the backfill; leaving announces nothing; failed materials are not retried this session',async()=>{
  const video={...version,id:'v-vid',fileName:'spot.mp4',mimeType:'video/mp4'};
  api.list.mockResolvedValue(data([material(),material({id:'m-2',title:'Spot',currentVersion:video})]));
  const signals:AbortSignal[]=[];api.missing.mockImplementation(({signal}:{signal:AbortSignal})=>{signals.push(signal);return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({ok:false})));});
  let view=setup(true);
  fireEvent.click(await screen.findByRole('button',{name:'Generar portadas faltantes (2)'}));
  fireEvent.click(await screen.findByRole('button',{name:'Detener'}));
  await waitFor(()=>expect(api.warning).toHaveBeenCalledWith('Se generaron 0 portadas. Generación detenida.',{duration:10000}));
  expect(signals[0].aborted).toBe(true);expect(api.missing).toHaveBeenCalledTimes(1);
  view.unmount();vi.clearAllMocks();api.missing.mockImplementation(({signal}:{signal:AbortSignal})=>{signals.push(signal);return new Promise(resolve=>signal.addEventListener('abort',()=>resolve({ok:false})));});
  view=setup(true);fireEvent.click(await screen.findByRole('button',{name:'Generar portadas faltantes (2)'}));await screen.findByText('Generando portadas… 1 de 2');
  view.unmount();expect(signals[1].aborted).toBe(true);await new Promise(r=>setTimeout(r,20));
  expect(api.warning).not.toHaveBeenCalled();expect(api.success).not.toHaveBeenCalled();expect(api.missing).toHaveBeenCalledTimes(1);
  // A material that failed earlier in this session is left out of the count and the loop.
  failedAutoCoverIds.add('m-1');setup(true);expect(await screen.findByRole('button',{name:'Generar portadas faltantes (1)'})).toBeTruthy();
 });
 it('offers no cover generation without storage',async()=>{
  api.list.mockResolvedValue(data([material()],false));setup(true);await screen.findByRole('article',{name:'Folleto de tarifas'});
  expect(screen.queryByRole('button',{name:/Generar portadas faltantes/})).toBeNull();
 });
 it('hands the admin actions to the page header when the page renders one',async()=>{
  api.list.mockResolvedValue(data([material()]));
  render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><SalesMaterialPanel admin header={actions=><header data-testid="page-header">{actions}</header>}/></QueryClientProvider></MemoryRouter></MantineProvider>);
  const header=await screen.findByTestId('page-header');
  await waitFor(()=>expect(within(header).getByRole('button',{name:'Generar portadas faltantes (1)'})).toBeTruthy());expect(within(header).getByRole('button',{name:'Subir material'})).toBeTruthy();
 });
});
