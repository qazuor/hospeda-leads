import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {ContactTemplateDialog} from './ContactTemplateDialog';
import {getCommercialDetail} from '../endpoints/commercial.schema';
import {getCommunication,postCommunication} from '../endpoints/communication.schema';

const account={id:'5',nombre:'Hotel Sol',ciudad:'Colón',tipo:'Hotel',subtipo:null,email:'hotel@example.com',telefono:'+5493447111111',whatsapp:null,sitioWeb:null,isClient:false,doNotContact:false,assignedUserEmail:'seller@example.com',perfilInstagram:null};
const contacts=[{id:'21',name:'Ana',phone:'+5493442000002',email:null,isPrimary:true,deletedAt:null},{id:'22',name:'Beto',phone:'+5493442000003',email:null,isPrimary:false,deletedAt:null}];
vi.mock('../endpoints/commercial.schema',()=>({getCommercialDetail:vi.fn()}));
vi.mock('../endpoints/communication.schema',()=>({getCommunication:vi.fn(),postCommunication:vi.fn()}));
vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:{type:'authenticated',user:{id:'u',email:'seller@example.com',role:'user'}}})}));
const templates=[{id:'1',name:'Presentación',channel:'whatsapp',purpose:'first_contact',body:'Hola {{contact}}',active:true},{id:'2',name:'Seguimiento',channel:'whatsapp',purpose:'resume',body:'Retomamos',active:true}];
const show=(props:Partial<React.ComponentProps<typeof ContactTemplateDialog>>={})=>render(<MantineProvider><MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><ContactTemplateDialog open channel="whatsapp" lead={null} general={{accountId:'5',purpose:'first_contact',otherPurpose:''}} templates={templates as never} onOpenChange={vi.fn()} {...props}/></QueryClientProvider></MemoryRouter></MantineProvider>);
beforeEach(()=>{
 window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));
 vi.mocked(getCommercialDetail).mockResolvedValue({account,contacts,opportunities:[],users:[],senderProfiles:[]} as never);
 vi.mocked(getCommunication).mockResolvedValue({restrictions:[],activeRestrictions:[],recentMessages:[],recentContactHours:72,openManagements:[]} as never);
});
afterEach(()=>{cleanup();vi.clearAllMocks();});

describe('ContactTemplateDialog · business contact (spec 96 D5)',()=>{
 it('speaks only of the business: no management wording in the header or the scope line (spec 111)',async()=>{
  show({initialContactId:'21'});
  await screen.findByRole('button',{name:/Presentación/});
  expect(document.body.textContent).not.toMatch(/gesti[oó]n/i);
  expect(await screen.findByText(/^Modelos generales y de Hotel que corresponden al estado del negocio\./)).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Perfil: sin definir/);
 });
 it('lists the status purpose first, keeps the other allowed generic templates (smoke M5) and prepares a general draft with the template purpose',async()=>{
  vi.mocked(postCommunication).mockReturnValue(new Promise(()=>{}));
  show({initialContactId:'21',pickers:<p>pickers here</p>});
  expect(screen.getByText('pickers here')).toBeTruthy();
  const template=await screen.findByRole('button',{name:/Presentación/});
  expect(screen.getByRole('button',{name:/Seguimiento/})).toBeTruthy();
  await waitFor(()=>expect((template as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByText((_,el)=>el?.tagName==='P'&&/^Para: Ana · \+5493442000002/.test(el.textContent??''))).toBeTruthy();
  fireEvent.click(template);
  await waitFor(()=>expect(vi.mocked(postCommunication).mock.calls[0]?.[0]).toMatchObject({action:'prepare_general',accountId:'5',contactId:'21',channel:'whatsapp',purpose:'first_contact',otherPurpose:null,templateId:'1'}));
 });
 it('starts on the business WhatsApp/phone and still offers every person (smoke N17)',async()=>{
  show();
  fireEvent.click(await screen.findByRole('button',{name:'Cambiar'}));
  const select=await screen.findByLabelText('Destinatario') as HTMLSelectElement;
  await waitFor(()=>expect([...select.options].map(o=>o.textContent)).toEqual(['Del negocio · +5493447111111','Ana · Principal','Beto']));
  expect(select.value).toBe('');
 });
 it('uses the business WhatsApp (over its landline) as a usable recipient when the business also has a primary person with a phone (smoke 2)',async()=>{
  // Arrange
  vi.mocked(getCommercialDetail).mockResolvedValue({account:{...account,whatsapp:'3447 15 222222',telefono:'03447 421100'},contacts:[contacts[0]],opportunities:[],users:[],senderProfiles:[]} as never);
  vi.mocked(postCommunication).mockReturnValue(new Promise(()=>{}));
  show();
  // Act
  const template=await screen.findByRole('button',{name:/Presentación/});
  await waitFor(()=>expect((template as HTMLButtonElement).disabled).toBe(false));
  // Assert
  expect(screen.getByText((_,el)=>el?.tagName==='P'&&/^Para: 3447 15 222222/.test(el.textContent??''))).toBeTruthy();
  fireEvent.click(template);
  await waitFor(()=>expect(vi.mocked(postCommunication).mock.calls[0]?.[0]).toMatchObject({action:'prepare_general',contactId:null,templateId:'1'}));
 });
 it('keeps the templates off with the parent reason and shows only the pickers without a scope',async()=>{
  show({blockReason:'Completá la aclaración del propósito.',initialContactId:'21'});
  const template=await screen.findByRole('button',{name:/Presentación/});
  await waitFor(()=>expect(getCommercialDetail).toHaveBeenCalled());
  expect((template as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getAllByText('Completá la aclaración del propósito.').length).toBeGreaterThan(0);
  cleanup();
  show({general:undefined,lead:null,pickers:<p>pickers here</p>,blockReason:'Elegí sobre qué es el contacto.'});
  expect(screen.getByText('Elegí sobre qué es el contacto.')).toBeTruthy();
  expect(screen.queryByRole('button',{name:/Presentación/})).toBeNull();
 });
 it('has no chained «Anotar cómo salió» step',async()=>{
  vi.mocked(postCommunication).mockResolvedValue({id:'m',accountId:'5',leadId:null,contactId:'21',channel:'whatsapp',recipient:'+5493442000002',recipientName:'Ana',subject:'',body:'Hola Ana',htmlBody:null,textBody:'Hola Ana',templateSnapshot:null,ownerEmail:'seller@example.com',activityId:null,outboxId:null,taskId:null,status:'draft',revision:0,lastInteractionAt:null,lastActorEmail:null,createdAt:new Date(),updatedAt:new Date()} as never);
  show({initialContactId:'21'});
  const template=await screen.findByRole('button',{name:/Presentación/});
  await waitFor(()=>expect((template as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(template);
  expect(await screen.findByRole('heading',{name:'Revisá el contenido final'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Anotar cómo salió'})).toBeNull();
 });
 it('keeps «Escribir desde cero» in the footer, away from the templates, and it prepares a free draft',async()=>{
  vi.mocked(postCommunication).mockReturnValue(new Promise(()=>{}));
  show({initialContactId:'21'});
  const free=await screen.findByRole('button',{name:'Escribir desde cero'});
  await waitFor(()=>expect((free as HTMLButtonElement).disabled).toBe(false));
  const template=screen.getByRole('button',{name:/Sugerido para este negocio.*Presentación/});
  expect(template.compareDocumentPosition(free)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(free.parentElement?.closest('[class*="footer"]')).toBeTruthy();
  fireEvent.click(free);
  await waitFor(()=>expect(vi.mocked(postCommunication).mock.calls[0]?.[0]).toMatchObject({action:'prepare_general',templateId:null,variation:0}));
 });
 it('offers «Otra redacción» on a draft whose template has alternatives, asking for the next one',async()=>{
  const draft=(snapshot:Record<string,unknown>)=>({id:'m'+String(snapshot.variation),accountId:'5',leadId:null,contactId:'21',channel:'whatsapp',recipient:'+5493442000002',recipientName:'Ana',subject:'',body:'Hola Ana',htmlBody:null,textBody:'Hola Ana',templateSnapshot:snapshot,ownerEmail:'seller@example.com',activityId:null,outboxId:null,taskId:null,status:'draft',revision:0,lastInteractionAt:null,lastActorEmail:null,createdAt:new Date(),updatedAt:new Date()}) as never;
  const phrase=(texts:string[])=>({body:'{{cierre}}',subject:null,context:{__seed:'s'},variantPicks:{cierre:'0'},variables:[{key:'cierre',label:'Cierre',description:'',source:{kind:'text',key:''},active:true,alternatives:texts.map((text,i)=>({id:String(i),text,conditions:{}}))}]});
  vi.mocked(postCommunication).mockResolvedValueOnce(draft({id:'1',name:'Presentación',version:'v1234567890',variation:0,...phrase(['Saludos','Abrazo'])})).mockResolvedValueOnce(draft({id:'1',name:'Presentación',version:'v1234567890',variation:1,...phrase(['Saludos'])}));
  show({initialContactId:'21'});
  const template=await screen.findByRole('button',{name:/Presentación/});
  expect(screen.queryByRole('button',{name:'Otra redacción'})).toBeNull();
  await waitFor(()=>expect((template as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(template);
  fireEvent.click(await screen.findByRole('button',{name:'Otra redacción'}));
  await waitFor(()=>expect(vi.mocked(postCommunication).mock.calls[1]?.[0]).toMatchObject({action:'prepare_general',templateId:'1',variation:1}));
  // Nothing left to vary: the button goes away.
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Otra redacción'})).toBeNull());
 });
});
