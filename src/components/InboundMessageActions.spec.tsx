import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import type {InboundMessage} from '../endpoints/communication.schema';

const mocks=vi.hoisted(()=>({postCommunication:vi.fn(),role:'user'}));
vi.mock('../endpoints/communication.schema',async original=>({...await original<typeof import('../endpoints/communication.schema')>(),postCommunication:mocks.postCommunication}));
vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:{type:'authenticated',user:{id:1,email:'seller@example.com',displayName:'Seller',role:mocks.role}}})}));
import {InboundMessageActions,canWriteInbound} from './InboundMessageActions';
import type {CommercialDetail} from '../endpoints/commercial.schema';

const inbound={id:'4f1c2b3a-1111-4222-8333-944455556666',channel:'email',receivedAt:new Date('2026-10-20T12:00:00Z'),fromAddress:'guest@example.com',fromName:'Guest',subject:'Availability',textBody:'¿Tienen lugar en enero?',status:'pending_review',isAutomatic:false,autoRegistrationId:null,autoRegistrationUserEmail:null,matchMethod:'',linkedMessageId:null,responseId:null,attachments:[],canReply:true,replyAvailable:true,replyRestricted:false} as unknown as InboundMessage;
const mount=(props:Partial<Parameters<typeof InboundMessageActions>[0]>={})=>{const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const invalidate=vi.spyOn(client,'invalidateQueries');const onRegister=vi.fn();render(<MantineProvider><QueryClientProvider client={client}><InboundMessageActions item={inbound} canWrite onRegister={onRegister} {...props}/></QueryClientProvider></MantineProvider>);return {invalidate,onRegister};};
beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
beforeEach(()=>{mocks.postCommunication.mockReset();mocks.role='user';});
afterEach(cleanup);

describe('InboundMessageActions (Bandeja, spec 111)',()=>{
 it('dismisses with a trimmed reason and refreshes the inbox',async()=>{
  // Arrange
  const {invalidate}=mount();mocks.postCommunication.mockResolvedValue({ok:true});
  // Act
  fireEvent.click(screen.getByRole('button',{name:'No es una respuesta'}));const dialog=await screen.findByRole('dialog');
  const submit=within(dialog).getByRole('button',{name:'Descartar email'}) as HTMLButtonElement;expect(submit.disabled).toBe(true);
  fireEvent.change(within(dialog).getByLabelText('Motivo'),{target:{value:'  spam de proveedor  '}});fireEvent.click(submit);
  // Assert
  await waitFor(()=>expect(mocks.postCommunication).toHaveBeenCalled());
  expect(mocks.postCommunication.mock.calls[0][0]).toEqual(expect.objectContaining({action:'inbound_dismiss',inboundId:inbound.id,reason:'spam de proveedor'}));
  await waitFor(()=>expect(invalidate).toHaveBeenCalledWith({queryKey:['inbox']}));
 });
 it('keeps the reason and shows the error when the dismissal fails',async()=>{
  mount();mocks.postCommunication.mockRejectedValue(new Error('El mensaje ya fue revisado'));
  fireEvent.click(screen.getByRole('button',{name:'No es una respuesta'}));const dialog=await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Motivo'),{target:{value:'No corresponde'}});fireEvent.click(within(dialog).getByRole('button',{name:'Descartar email'}));
  expect((await within(dialog).findByRole('alert')).textContent).toBe('El mensaje ya fue revisado');
  expect((within(dialog).getByLabelText('Motivo') as HTMLInputElement).value).toBe('No corresponde');
 });
 it('hands «Registrar comunicación» to the host',()=>{
  const {onRegister}=mount({registerLabel:'Registrar comunicación'});
  fireEvent.click(screen.getByRole('button',{name:'Registrar comunicación'}));
  expect(onRegister).toHaveBeenCalledWith(inbound);
 });
 it('offers «Responder» only when the server offers a reply',()=>{
  mount({item:{...inbound,canReply:false}});
  expect(screen.queryByRole('button',{name:'Responder'})).toBeNull();
  expect(screen.getByRole('button',{name:'Registrar respuesta'})).toBeTruthy();
 });
 it('offers no register or dismiss without write access',()=>{
  mount({canWrite:false});
  expect(screen.getByRole('button',{name:'Responder'})).toBeTruthy();
  expect(screen.queryByRole('button',{name:'Registrar respuesta'})).toBeNull();
  expect(screen.queryByRole('button',{name:'No es una respuesta'})).toBeNull();
 });
});

describe('canWriteInbound',()=>{
 const detail=(owner:string)=>({account:{assignedUserEmail:owner}}) as unknown as CommercialDetail;
 it('allows the admin and the business owner only',()=>{
  expect(canWriteInbound({admin:true,userEmail:'a@x.com',detail:undefined})).toBe(true);
  expect(canWriteInbound({admin:false,userEmail:'s@x.com',detail:detail('s@x.com')})).toBe(true);
  expect(canWriteInbound({admin:false,userEmail:'s@x.com',detail:detail('o@x.com')})).toBe(false);
  expect(canWriteInbound({admin:false,userEmail:'s@x.com',detail:undefined})).toBe(false);
 });
});
