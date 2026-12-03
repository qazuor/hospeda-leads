import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import type {ReviewItem} from '../../endpoints/admin_review.schema';

const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock('../../endpoints/admin_review.schema',async original=>({...await original<typeof import('../../endpoints/admin_review.schema')>(),getAdminReview:mocks.get,saveAdminReview:mocks.save}));
vi.mock('sonner',()=>({toast:{success:vi.fn(),error:vi.fn()}}));
import {AdminReviewQueue,reasonBlocked,retakeBlocked,reviewCardText,reviewSuccessMessage} from './AdminReviewQueue';
import {nextBusinessDay} from '../../helpers/crmDates';
import {localDay} from '../../helpers/workDates';

const account={id:'12',code:'H12',name:'Café de la Plaza',city:'Concepción del Uruguay'};
const sale:ReviewItem={kind:'sale',saleId:'3',account,sellerName:'Morena',soldAt:new Date('2026-11-27T15:00:00Z'),rubro:'Comer y salir',openTasks:1};
const request:ReviewItem={kind:'request',requestId:'4',account:{...account,id:'13',code:'H13',name:'Hostería del Río',city:'Colón'},requesterName:'Morena',ownerName:'Lucía',lastContactDays:40,groupCodes:[],createdAt:new Date(),requestKind:'transfer',newBusiness:null};
const newBusiness:ReviewItem={...request,requestId:'6',ownerName:'Lucía',requestKind:'new_business',newBusiness:{nombre:'Hostería del Río Norte',ciudad:'Colón',rubro:'Alojamiento',whatsapp:'3447 15 222222',telefono:'3447 421180',perfilInstagram:null}};
const report:ReviewItem={kind:'not_exists',reportId:'5',account:{...account,id:'14',code:'H14',name:'Bar Viejo',city:null},reporterName:'Lucía',note:'Cerró en 2025',createdAt:new Date()};
beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
beforeEach(()=>{mocks.get.mockReset();mocks.save.mockReset();mocks.get.mockResolvedValue({items:[sale,request,report],count:3});});
afterEach(cleanup);
const mount=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter><AdminReviewQueue/></MemoryRouter></QueryClientProvider></MantineProvider>);

describe('AdminReviewQueue (spec 111 «Para revisar»)',()=>{
 it('gives each decision a specific toast instead of «Listo.» (smoke 3 C2)',()=>{
  expect(reviewSuccessMessage({input:{action:'reject_sale',saleId:'1',reason:'No pagó',retakeOn:'2026-12-10'}})).toBe('Venta rechazada. Le avisamos al vendedor con tu motivo.');
  const newBusiness={kind:'request',requestId:'9',requestKind:'new_business',requesterName:'Morena',account,ownerName:null,lastContactDays:null,newBusiness:null,createdAt:new Date()} as unknown as ReviewItem;
  expect(reviewSuccessMessage({input:{action:'approve_request',requestId:'9'},item:newBusiness})).toBe('Negocio creado para Morena. Le avisamos.');
  expect(reviewSuccessMessage({input:{action:'approve_request',requestId:'9'},item:newBusiness})).not.toMatch(/^Listo/);
 });
 it('writes each card as the mockup does',()=>{
  expect(reviewCardText({item:sale})).toEqual({title:'Venta por confirmar',detail:'Morena la marcó como vendida el vie 27/11 · Comer y salir'});
  // Smoke 3 m1: the card says who marked the sale when it was not its seller.
  expect(reviewCardText({item:{...sale,markedByMe:true} as ReviewItem}).detail).toBe('La marcaste como vendida para Morena el vie 27/11 · Comer y salir');
  expect(reviewCardText({item:{...sale,markedByName:'Otra admin'} as ReviewItem}).detail).toBe('Otra admin la marcó como vendida para Morena el vie 27/11 · Comer y salir');
  expect(reviewCardText({item:request}).detail).toBe('Morena lo pide · hoy lo tiene Lucía (último contacto hace 40 días)');
  // Spec 111 smoke M3 + owner decision 2026-12-02: a referral reaches the admin role through the queue, in the mode the seller chose.
  const referral:ReviewItem={kind:'referral',account,mode:'help',sellerName:'Morena',note:'Quiere hablar con alguien de Hospeda',createdAt:new Date()};
  expect(reviewCardText({item:referral})).toEqual({title:'Pide ayuda al admin',detail:'Morena pide ayuda: «Quiere hablar con alguien de Hospeda». Sigue a cargo con sus tareas y la venta es suya. Cuando termines, cerrá la ayuda.'});
  expect(reviewCardText({item:{...referral,mode:'handover',sellerName:null,note:null} as ReviewItem})).toEqual({title:'Pasado al admin',detail:'Quien lo derivó te lo pasó. Está a tu cargo con sus tareas pendientes. Si se lo devolvés, vuelve con sus tareas pendientes.'});
  // Smoke 3 C7: a note that already ends with a period gets no second one after the closing quote.
  expect(reviewCardText({item:{...referral,mode:'handover',note:'Lo dejo, ver la nota de arriba.'} as ReviewItem}).detail).toBe('Morena te lo pasó: «Lo dejo, ver la nota de arriba.» Está a tu cargo con sus tareas pendientes. Si se lo devolvés, vuelve con sus tareas pendientes.');
  expect(reviewCardText({item:{...request,ownerName:null} as ReviewItem}).detail).toBe('Morena lo pide · hoy no tiene responsable');
  expect(reviewCardText({item:report}).detail).toBe('Lucía avisa que el negocio no existe: «Cerró en 2025»');
  expect(reasonBlocked({text:'no',min:3})).toBe('Escribí el motivo (al menos 3 letras).');expect(reasonBlocked({text:'',min:0})).toBe('');
 });
 it('closes a help and switches a handover back to help from the referral cards, each after a confirmation (smoke 3 m3)',async()=>{
  // Arrange
  const help:ReviewItem={kind:'referral',account:{...account,id:'20',code:'H20',name:'Posada Sol'},mode:'help',sellerName:'Morena',note:null,createdAt:new Date()};
  const handover:ReviewItem={kind:'referral',account:{...account,id:'21',code:'H21',name:'Cabañas Luna'},mode:'handover',sellerName:'Lucía',note:null,createdAt:new Date()};
  mocks.get.mockResolvedValue({items:[help,handover],count:2});mocks.save.mockResolvedValue({ok:true,message:null});
  mount();
  // Act
  const helpCard=(await screen.findByText('Posada Sol')).closest('li')!;
  fireEvent.click(within(helpCard as HTMLElement).getByRole('button',{name:'Cerrar ayuda'}));
  const closeDialog=await screen.findByRole('dialog');
  expect(mocks.save).not.toHaveBeenCalled();
  expect(within(closeDialog).getByText(/sigue con su vendedor/)).toBeTruthy();
  fireEvent.click(within(closeDialog).getByRole('button',{name:'Cerrar ayuda'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  const handoverCard=screen.getByText('Cabañas Luna').closest('li')!;
  await waitFor(()=>expect((within(handoverCard as HTMLElement).getByRole('button',{name:'Cambiar a ayuda'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(within(handoverCard as HTMLElement).getByRole('button',{name:'Cambiar a ayuda'}));
  const switchDialog=await screen.findByRole('dialog');
  expect(within(switchDialog).getByText(/tareas pendientes/)).toBeTruthy();
  fireEvent.click(within(switchDialog).getByRole('button',{name:'Cambiar a ayuda'}));
  // Assert
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
  expect(mocks.save.mock.calls[0][0]).toEqual({action:'referral_end',accountId:'20'});
  expect(mocks.save.mock.calls[1][0]).toEqual({action:'referral_mode',accountId:'21',mode:'help'});
  expect(within(handoverCard as HTMLElement).getByRole('button',{name:'Devolver al vendedor'})).toBeTruthy();
 });
 it('confirms a sale with one click and blocks the other actions while it saves',async()=>{
  // Arrange
  let resolve:(value:unknown)=>void=()=>{};mocks.save.mockReturnValue(new Promise(r=>{resolve=r;}));
  mount();
  // Act
  fireEvent.click(await screen.findByRole('button',{name:'Confirmar venta'}));
  // Assert
  await waitFor(()=>expect(mocks.save).toHaveBeenCalled());expect(mocks.save.mock.calls[0][0]).toEqual({action:'confirm_sale',saleId:'3'});
  expect((screen.getByRole('button',{name:'Pasárselo a Morena'}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole('button',{name:'Confirmando…'})).toBeTruthy();
  resolve({ok:true,message:null});
  await waitFor(()=>expect(mocks.get).toHaveBeenCalledTimes(2));
 });
 it('rejects a sale with a reason, keeps it on error and retries',async()=>{
  mocks.save.mockRejectedValueOnce(new Error('La venta ya fue revisada')).mockResolvedValueOnce({ok:true,message:null});
  mount();
  fireEvent.click((await screen.findAllByRole('button',{name:'Rechazar'}))[0]!);
  const dialog=await screen.findByRole('dialog');
  const submit=within(dialog).getByRole('button',{name:'Rechazar venta'}) as HTMLButtonElement;expect(submit.disabled).toBe(true);
  fireEvent.change(dialog.querySelector('textarea')!,{target:{value:'  No pagó todavía '}});
  fireEvent.click(submit);
  expect((await within(dialog).findByRole('alert')).textContent).toBe('La venta ya fue revisada');
  expect(dialog.querySelector('textarea')!.value).toBe('  No pagó todavía ');
  fireEvent.click(within(dialog).getByRole('button',{name:'Reintentar'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));
  // Owner decision N6: the reject carries «¿Cuándo retomar?», prefilled with the next business day.
  expect(mocks.save.mock.calls[1][0]).toEqual({action:'reject_sale',saleId:'3',reason:'No pagó todavía',retakeOn:nextBusinessDay({today:localDay()})});
 });
 it('«Cancelar sus tareas» asks first and keeps the sale pending (owner decision N6)',async()=>{
  mocks.save.mockResolvedValue({ok:true,message:'Se canceló 1 tarea. La venta sigue por confirmar.'});
  mount();
  fireEvent.click(await screen.findByRole('button',{name:'Cancelar sus tareas'}));
  const dialog=await screen.findByRole('dialog');
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button',{name:'Cancelar sus tareas'}));
  await waitFor(()=>expect(mocks.save.mock.calls[0]?.[0]).toEqual({action:'cancel_sale_tasks',saleId:'3'}));
 });
 it('turns «Cancelar sus tareas» off with a reason when there is nothing to cancel (smoke 2)',async()=>{
  mocks.get.mockResolvedValue({items:[{...sale,openTasks:0}],count:1});
  mount();
  const button=await screen.findByRole('button',{name:'Cancelar sus tareas'});
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(screen.queryByRole('dialog')).toBeNull();
 });
 it('blocks a past or missing retake day',()=>{
  expect(retakeBlocked({retakeOn:'',today:'2026-12-02'})).toBe('Elegí cuándo retomar.');
  expect(retakeBlocked({retakeOn:'2026-12-01',today:'2026-12-02'})).toBe('La fecha para retomar no puede ser anterior a hoy.');
  expect(retakeBlocked({retakeOn:'2026-12-02',today:'2026-12-02'})).toBe('');
  expect(nextBusinessDay({today:'2026-12-04'})).toBe('2026-12-07');
 });
 it('handles requests and «no existe» reports',async()=>{
  mocks.save.mockResolvedValue({ok:true,message:null});
  mount();
  fireEvent.click(await screen.findByRole('button',{name:'Pasárselo a Morena'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));expect(mocks.save.mock.calls[0][0]).toEqual({action:'approve_request',requestId:'4'});
  await waitFor(()=>expect((screen.getByRole('button',{name:'Sí existe'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:'Sí existe'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));expect(mocks.save.mock.calls[1][0]).toEqual({action:'report_dismiss',reportId:'5'});
 });
 it('«Es otro negocio»: shows the business to create and creates it for the seller or answers that it is the same one',async()=>{
  // Arrange
  mocks.get.mockResolvedValue({items:[newBusiness],count:1});mocks.save.mockResolvedValue({ok:true,message:null});
  expect(reviewCardText({item:newBusiness})).toEqual({title:'Pedido de alta',detail:'Morena pide crear «Hostería del Río Norte» (Colón · Alojamiento · WhatsApp 3447 15 222222 · Fijo 3447 421180): dice que es otro negocio, distinto de este (lo tiene Lucía)'});
  // Owner decision N2: the seller's «¿Por qué es otro negocio?» shows on the card when she wrote one.
  const withReason={...newBusiness,newBusiness:{...newBusiness.newBusiness!,reason:'Otra dirección, otro dueño'}};
  expect(reviewCardText({item:withReason}).detail).toBe('Morena pide crear «Hostería del Río Norte» (Colón · Alojamiento · WhatsApp 3447 15 222222 · Fijo 3447 421180): dice que es otro negocio, distinto de este (lo tiene Lucía). Por qué: «Otra dirección, otro dueño»');
  mount();
  // Act
  fireEvent.click(await screen.findByRole('button',{name:'Crearlo para Morena'}));
  // Assert
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(1));expect(mocks.save.mock.calls[0][0]).toEqual({action:'approve_request',requestId:'6'});
  expect(screen.queryByRole('button',{name:'Pasárselo a Morena'})).toBeNull();
  await waitFor(()=>expect((screen.getByRole('button',{name:'Es el mismo'}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button',{name:'Es el mismo'}));
  const dialog=await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button',{name:'No crearlo'}));
  await waitFor(()=>expect(mocks.save).toHaveBeenCalledTimes(2));expect(mocks.save.mock.calls[1][0]).toEqual({action:'reject_request',requestId:'6'});
 });
 it('an «Es otro negocio» request with an invalid draft is never shown as a transfer and only offers rejecting',async()=>{
  // Arrange
  const broken:ReviewItem={...request,requestId:'7',requestKind:'new_business',newBusiness:null};
  mocks.get.mockResolvedValue({items:[broken],count:1});
  // Act
  mount();
  // Assert
  expect(await screen.findByText(/pero el pedido no tiene datos válidos/)).toBeTruthy();
  expect(reviewCardText({item:broken}).title).toBe('Pedido de alta');
  expect(screen.queryByRole('button',{name:'Pasárselo a Morena'})).toBeNull();
  expect(screen.queryByRole('button',{name:'Crearlo para Morena'})).toBeNull();
  expect(screen.getAllByRole('button').map(b=>b.textContent)).toEqual(['Rechazar']);
 });
 it('says when there is nothing to review',async()=>{
  mocks.get.mockResolvedValue({items:[],count:0});mount();
  expect(await screen.findByText(/No hay nada para revisar/)).toBeTruthy();
 });
});
