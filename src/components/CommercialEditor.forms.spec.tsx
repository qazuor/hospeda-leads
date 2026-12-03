import React from 'react';
import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import type {Account,CommercialDetail,Contact} from '../endpoints/commercial.schema';

const mocks=vi.hoisted(()=>({save:vi.fn(),check:vi.fn(async()=>({candidates:[]})),success:vi.fn()}));
vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:{type:'authenticated',user:{id:1,email:'admin@example.com',displayName:'Admin',role:'admin'}}})}));
const catalog={types:['Alojamiento','Gastronomía'],subtypes:[{id:'1',typeName:'Alojamiento',name:'Hotel',active:true},{id:'2',typeName:'Gastronomía',name:'Restaurante',active:true}],users:[],contactPositions:['Propietario/a','Encargado/a'],contactChannels:['WhatsApp','Email'],cities:[{id:'1',name:'San José'},{id:'2',name:'Peña'}]};
const settings=vi.hoisted(()=>({load:vi.fn()}));
vi.mock('../endpoints/settings_GET.schema',()=>({getSettings:()=>settings.load()}));
vi.mock('../endpoints/commercial.schema',()=>({saveCommercial:mocks.save}));
vi.mock('../helpers/crmFeedback',()=>({crmSuccess:mocks.success}));
import {CommercialEditor,savedBusinessAction} from './CommercialEditor';

beforeAll(()=>{
 window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));
 globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
});
beforeEach(()=>{settings.load.mockReset();settings.load.mockImplementation(async()=>catalog);mocks.save.mockReset();mocks.save.mockResolvedValue({id:'55'});mocks.success.mockReset();});
afterEach(cleanup);

const wrap=(node:React.ReactNode)=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider></MantineProvider>);
const account={id:'7',nombre:'Hotel Sol',ciudad:'San Jose',tipo:'Alojamiento',subtipo:null,classifications:[{tipo:'Alojamiento',subtipo:null}],assignedUserEmail:'admin@example.com'} as unknown as Account;
const detail={account,contacts:[],users:[],canEditContactData:true} as unknown as CommercialDetail;
const person=(position:string)=>({id:'3',accountId:'7',name:'Ana',position,phone:null,email:null,preferredChannel:'Whatsapp',notes:null,isPrimary:true,deletedAt:null}) as unknown as Contact;
const help='Este valor no está en la lista actual. Elegí uno de la lista para corregirlo.';

describe('values outside the catalog (spec 104, 25)',()=>{
 it('a stored «Duenio» reads «Duenio · no está en la lista» with the help, which goes away after choosing a catalog value',async()=>{
  wrap(<CommercialEditor target={{kind:'contact',item:person('Duenio')}} detail={detail} onClose={()=>{}}/>);
  const position=await screen.findByRole('combobox',{name:'Cargo'}) as HTMLSelectElement;
  await screen.findByRole('option',{name:'Propietario/a'});
  expect(screen.getByRole('option',{name:'Duenio · no está en la lista'})).toBeTruthy();
  expect(screen.queryByText(/histórico/)).toBeNull();
  expect(screen.getAllByText(help)).toHaveLength(2);
  expect(position.getAttribute('aria-describedby')).toBeTruthy();
  fireEvent.change(position,{target:{value:'Propietario/a'}});
  expect(screen.queryByRole('option',{name:'Duenio · no está en la lista'})).toBeNull();
  expect(screen.getAllByText(help)).toHaveLength(1);
 });
 it('a catalog value shows no help',async()=>{
  wrap(<CommercialEditor target={{kind:'contact',item:{...person('Propietario/a'),preferredChannel:'WhatsApp'} as Contact}} detail={detail} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'Encargado/a'});
  expect(screen.queryByText(help)).toBeNull();
 });
});

describe('while the catalog is still loading (spec 104, 25; review LOW)',()=>{
 it('the stored vertical and cargo stay selected and nothing is flagged as off the list',async()=>{
  settings.load.mockImplementation(()=>new Promise(()=>{}));
  wrap(<CommercialEditor target={{kind:'account',item:account}} detail={detail} onClose={()=>{}}/>);
  expect((screen.getAllByLabelText('Vertical')[0] as HTMLSelectElement).value).toBe('Alojamiento');
  expect(screen.queryByText(/no está en la lista/)).toBeNull();
  cleanup();
  wrap(<CommercialEditor target={{kind:'contact',item:person('Propietario/a')}} detail={detail} onClose={()=>{}}/>);
  expect((screen.getByRole('combobox',{name:'Cargo'}) as HTMLSelectElement).value).toBe('Propietario/a');
  expect(screen.queryByText(/no está en la lista/)).toBeNull();
 });
});

describe('referral to the admin (spec 107, review HIGH; owner decision 2026-12-02)',()=>{
 it('starts a business in «Pedir ayuda» with its seller, shows no false group notice, and keeps that owner on a name-only save',async()=>{
  const referred={...account,assignedUserEmail:'owner@example.com',referredToLeandro:true,referralMode:'help',referredOriginalOwnerEmail:'owner@example.com'} as unknown as Account;
  const referredDetail={...detail,account:referred,sellerGroup:{id:'12',state:'consistent',members:[{id:'7',name:'Hotel Sol',city:'San Jose',status:'new',assignedUserEmail:'owner@example.com',effectiveSellerEmail:'owner@example.com',archived:false,deleted:false,merged:false},{id:'8',name:'Hotel Norte',city:'Colón',status:'new',assignedUserEmail:'owner@example.com',effectiveSellerEmail:'owner@example.com',archived:false,deleted:false,merged:false}]}} as unknown as CommercialDetail;
  wrap(<CommercialEditor target={{kind:'account',item:referred}} detail={referredDetail} onClose={()=>{}}/>);
  const responsible=await screen.findByRole('combobox',{name:'Responsable'}) as HTMLSelectElement;
  expect(responsible.value).toBe('owner@example.com');expect(screen.queryByRole('note')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());
  expect(mocks.save.mock.calls[0][0]).toMatchObject({action:'account_save',id:'7',assignedUserEmail:'owner@example.com'});
 });
 it('does not announce a group change when the current business is archived',async()=>{
  const current={...account,archivedAt:new Date()};const archivedDetail={...detail,account:current,sellerGroup:{id:'12',state:'consistent',members:[{id:'7',name:'Hotel Sol',city:null,status:'new',assignedUserEmail:'admin@example.com',effectiveSellerEmail:'admin@example.com',archived:false,deleted:false,merged:false},{id:'8',name:'Hotel Norte',city:null,status:'new',assignedUserEmail:'owner@example.com',effectiveSellerEmail:'owner@example.com',archived:false,deleted:false,merged:false}]}} as unknown as CommercialDetail;
  wrap(<CommercialEditor target={{kind:'account',item:current}} detail={archivedDetail} onClose={()=>{}}/>);
  const responsible=await screen.findByRole('combobox',{name:'Responsable'});fireEvent.change(responsible,{target:{value:'owner@example.com'}});
  expect(screen.queryByText(/También cambia el responsable/)).toBeNull();
 });
});

describe('saved toast (smoke 2)',()=>{
 it('omits «Ver negocio» when already on that business and keeps it elsewhere',()=>{
  expect(savedBusinessAction({id:'7',pathname:'/accounts/7'})).toBeUndefined();
  expect(savedBusinessAction({id:'7',pathname:'/accounts/7/'})).toBeUndefined();
  expect(savedBusinessAction({id:'7',pathname:'/accounts'})).toEqual({label:'Ver negocio',href:'/accounts/7'});
 });
});

describe('city from the catalog (spec 104, 37)',()=>{
 it('editing a business saves «San Jose» as the catalog «San José» and says so',async()=>{
  // A business without verticals saves an empty list (nothing is invented); «San José» only resolves once the catalog cities have loaded.
  wrap(<CommercialEditor target={{kind:'account',item:{...account,tipo:null,classifications:[]} as Account}} detail={detail} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());
  expect(mocks.save.mock.calls[0][0]).toMatchObject({action:'account_save',ciudad:'San José',classifications:[]});
  await waitFor(()=>expect(mocks.success).toHaveBeenCalledWith('Negocio guardado',expect.anything(),'Se guardó como «San José», la ciudad de la lista.'));
 });
});

describe('business data editor (spec 111 smoke B1)',()=>{
 it('shows «Datos de contacto» then «Links» and saves a payload the strict contract accepts, even with legacy research values',async()=>{
  const {commercialMutation}=await vi.importActual<typeof import('../endpoints/commercial.schema')>('../endpoints/commercial.schema');
  const legacy={...account,whatsapp:'3447 600700',verificationUrls:'https://x.example/a',verifiedOn:'2025-01-02',discoverySource:'Google',direccion:'Urquiza 1'} as unknown as Account;
  wrap(<CommercialEditor target={{kind:'account',item:legacy}} detail={{...detail,account:legacy}} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  const legends=[...document.querySelectorAll('legend')].map(l=>l.textContent);
  expect(legends.indexOf('Datos de contacto')).toBeLessThan(legends.indexOf('Links'));
  for(const name of ['WhatsApp','Email','Dirección','Teléfono fijo','Facebook','Instagram','Google Maps','Airbnb','Booking','Mercado Libre','Turismo Entre Ríos','Sitio web propio'])expect(screen.getByLabelText(name)).toBeTruthy();
  expect(screen.queryByText(/Fecha de verificación|Fuente de descubrimiento/)).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());
  const payload=mocks.save.mock.calls[0][0];
  expect(commercialMutation.safeParse(payload).success).toBe(true);
  expect(payload).not.toHaveProperty('verifiedOn');expect(payload).not.toHaveProperty('discoverySource');
  expect(payload).toMatchObject({whatsapp:'3447 600700',direccion:'Urquiza 1'});
  expect(payload).not.toHaveProperty('verificationUrls');// B-3: untouched links are not sent
 });
 it('does not block saving because of untouched legacy links, and sends them only when changed (B-3)',async()=>{
  const legacy={...account,verificationUrls:'https://a.example/x https://b.example/y http://intranet/x'} as unknown as Account;
  wrap(<CommercialEditor target={{kind:'account',item:legacy}} detail={{...detail,account:legacy}} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  expect((screen.getByLabelText('Otro link 3') as HTMLInputElement).value).toBe('http://intranet/x');
  fireEvent.change(screen.getByLabelText('Nombre del negocio'),{target:{value:'Hotel Sol 2'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));
  expect(mocks.save.mock.calls[0][0]).not.toHaveProperty('verificationUrls');
  fireEvent.change(screen.getByLabelText('Otro link 2'),{target:{value:'https://c.example/z'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(mocks.save.mock.calls[1][0].verificationUrls).toBe('https://a.example/x\nhttps://c.example/z\nhttp://intranet/x');
 });
 it('round-trips Mercado Libre and several «Otros links»',async()=>{
  const {commercialMutation}=await vi.importActual<typeof import('../endpoints/commercial.schema')>('../endpoints/commercial.schema');
  const item={...account,perfilMercadoLibre:'https://listado.mercadolibre.com.ar/hotel-sol',verificationUrls:'https://a.example\nhttps://b.example'} as unknown as Account;
  wrap(<CommercialEditor target={{kind:'account',item}} detail={{...detail,account:item}} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  expect((screen.getByLabelText('Mercado Libre') as HTMLInputElement).value).toBe('https://listado.mercadolibre.com.ar/hotel-sol');
  expect((screen.getByLabelText('Otro link 2') as HTMLInputElement).value).toBe('https://b.example');
  fireEvent.click(screen.getByRole('button',{name:'Agregar link'}));
  fireEvent.change(screen.getByLabelText('Otro link 3'),{target:{value:'https://c.example/x'}});
  fireEvent.click(screen.getAllByRole('button',{name:'Quitar'})[0]);
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());
  const payload=mocks.save.mock.calls[0][0];
  expect(commercialMutation.safeParse(payload).success).toBe(true);
  expect(payload).toMatchObject({perfilMercadoLibre:'https://listado.mercadolibre.com.ar/hotel-sol',verificationUrls:'https://b.example\nhttps://c.example/x'});
 });
 it('an invalid «Otro link» is explained before saving and nothing is sent',async()=>{
  wrap(<CommercialEditor target={{kind:'account',item:account}} detail={detail} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  fireEvent.click(screen.getByRole('button',{name:'Agregar link'}));
  fireEvent.change(screen.getByLabelText('Otro link 1'),{target:{value:'mi pagina'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  expect((await screen.findByRole('alert')).textContent).toMatch(/Revisá/);
  expect(mocks.save).not.toHaveBeenCalled();
 });
 it('a failed save shows a friendly message, never Zod JSON',async()=>{
  const {z}=await import('zod');
  mocks.save.mockImplementation(async()=>{z.object({}).strict().parse({verifiedOn:'x'});});
  wrap(<CommercialEditor target={{kind:'account',item:account}} detail={detail} onClose={()=>{}}/>);
  await screen.findByRole('option',{name:'San José',hidden:true});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  const alert=await screen.findByRole('alert');
  expect(alert.textContent).not.toContain('unrecognized_keys');expect(alert.textContent).toContain('Revisá');
 });
 it('the contract rejects an «Otro link» that is not a URL with a friendly message',async()=>{
  const {commercialMutation}=await vi.importActual<typeof import('../endpoints/commercial.schema')>('../endpoints/commercial.schema');
  const {crmError}=await import('../helpers/crmErrors');
  const r=commercialMutation.safeParse({action:'account_save',id:'7',nombre:'Hotel Sol',verificationUrls:'https://ok.example\nnope'});
  expect(r.success).toBe(false);if(!r.success)expect(crmError(r.error)).toContain('otros links');
 });
});

describe('Mandar a la Papelera (smoke N21)',()=>{
 it('drops the record queries and leaves the record instead of refetching it',async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  client.setQueryData(['commercial-detail','7'],detail);client.setQueryData(['work','business','7','pending'],[]);
  const onTrashed=vi.fn(),onSaved=vi.fn(),onClose=vi.fn();
  render(<MantineProvider><QueryClientProvider client={client}><MemoryRouter><CommercialEditor target={{kind:'delete_account'}} detail={detail} onClose={onClose} onSaved={onSaved} onTrashed={onTrashed}/></MemoryRouter></QueryClientProvider></MantineProvider>);
  fireEvent.change(await screen.findByRole('textbox'),{target:{value:'Registro duplicado'}});
  fireEvent.click(screen.getByRole('button',{name:/Mandar a la Papelera|Guardar/}));
  await waitFor(()=>expect(onTrashed).toHaveBeenCalledTimes(1));
  expect(mocks.save.mock.calls[0][0]).toMatchObject({action:'account_trash',accountIds:['7'],deleted:true,reason:'Registro duplicado'});
  expect(client.getQueryData(['commercial-detail','7'])).toBeUndefined();
  expect(client.getQueryData(['work','business','7','pending'])).toBeUndefined();
  expect(onSaved).not.toHaveBeenCalled();expect(onClose).toHaveBeenCalled();
 });
});

describe('legacy free-text roles (smoke N3)',()=>{
 it('shows «Dueña» as «Propietario/a», not as off-list',async()=>{
  wrap(<CommercialEditor target={{kind:'contact',item:person('Dueña')}} detail={detail} onClose={()=>{}}/>);
  const position=await screen.findByRole('combobox',{name:'Cargo'}) as HTMLSelectElement;
  await screen.findByRole('option',{name:'Propietario/a'});
  await waitFor(()=>expect(position.value).toBe('Propietario/a'));
  expect(screen.queryByRole('option',{name:'Dueña · no está en la lista'})).toBeNull();
 });
});

describe('«Agregar …» from the record (owner request 2026-12-03)',()=>{
 it.each([['whatsapp','WhatsApp'],['telefono','Teléfono fijo'],['perfilInstagram','Instagram'],['email','Email']] as const)('focuses %s when the editor opens',async(focus,label)=>{
  // Arrange
  const scrolled:Element[]=[];
  Element.prototype.scrollIntoView=function(this:Element){scrolled.push(this);};
  // Act
  wrap(<CommercialEditor target={{kind:'account',item:account,focus}} detail={detail} onClose={()=>{}}/>);
  const input=await screen.findByLabelText(label,{selector:'input'});
  // Assert: focused through data-autofocus, and scrolled into view once the drawer is open
  expect(input.hasAttribute('data-autofocus')).toBe(true);
  await waitFor(()=>expect(document.activeElement).toBe(input));
  await waitFor(()=>expect(scrolled).toContain(input));
 });
 it('saves through the normal business save path',async()=>{
  wrap(<CommercialEditor target={{kind:'account',item:account,focus:'whatsapp'}} detail={detail} onClose={()=>{}}/>);
  const input=await screen.findByLabelText('WhatsApp',{selector:'input'});
  fireEvent.change(input,{target:{value:'3447 421180'}});
  fireEvent.click(screen.getByRole('button',{name:'Guardar cambios'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());
  expect(mocks.save.mock.calls[0]![0]).toMatchObject({action:'account_save',id:'7',whatsapp:'3447 421180'});
 });
});
