import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MessageComposer} from './MessageComposer';
import {postCommunication,type PreparedMessage} from '../endpoints/communication.schema';
import {CrmApiError} from '../helpers/apiClient';
import {toast} from 'sonner';

vi.mock('sonner',()=>({toast:{error:vi.fn(),success:vi.fn(),info:vi.fn()}}));
vi.mock('./RichTemplateEditor',()=>({RichTemplateEditor:({ariaLabel}:{ariaLabel:string})=><textarea aria-label={ariaLabel}/>}));
vi.mock('../endpoints/communication.schema',async original=>({...(await original<typeof import('../endpoints/communication.schema')>()),postCommunication:vi.fn()}));
beforeAll(()=>{
 window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener:()=>{},removeEventListener:()=>{},addListener:()=>{},removeListener:()=>{},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);
 window.ResizeObserver=window.ResizeObserver||class{observe(){}unobserve(){}disconnect(){}};
});
afterEach(()=>{cleanup();vi.clearAllMocks();});

const message=(over:Partial<PreparedMessage>):PreparedMessage=>({id:'11111111-1111-4111-8111-111111111111',accountId:'5',contactId:'7',channel:'whatsapp',recipient:'+5493442000002',recipientName:'Ana',subject:'',body:'Texto viejo',htmlBody:null,textBody:'Texto viejo',templateSnapshot:null,ownerEmail:'seller@example.com',activityId:null,outboxId:null,taskId:null,status:'draft',revision:4,lastInteractionAt:null,lastActorEmail:null,createdAt:new Date('2026-10-01T15:30:00Z'),updatedAt:new Date('2026-10-01T15:30:00Z'),purpose:null,otherPurpose:null,...over});
const show=(initial:PreparedMessage,props:Partial<React.ComponentProps<typeof MessageComposer>>={})=>render(<MantineProvider><QueryClientProvider client={new QueryClient()}><MessageComposer initial={initial} {...props}/></QueryClientProvider></MantineProvider>);

describe('MessageComposer reused draft (report item 1.14)',()=>{
 it('asks before reopening an old draft instead of showing its editor',()=>{
  show(message({reusedDraft:true}));
  expect(screen.getByRole('group',{name:'Borrador anterior'}).textContent).toContain('Tenés un borrador del 1 de oct de 2026, 12:30');
  expect(screen.queryByRole('heading',{name:'Personalizá el mensaje'})).toBeNull();
 });
 it('continues with the old draft only when the seller chooses it',async()=>{
  show(message({reusedDraft:true}));
  fireEvent.click(screen.getByRole('button',{name:'Seguir con ese borrador'}));
  expect(await screen.findByRole('heading',{name:'Personalizá el mensaje'})).toBeTruthy();
  expect(screen.queryByRole('group',{name:'Borrador anterior'})).toBeNull();
  expect(postCommunication).not.toHaveBeenCalled();
 });
 it('discards the old draft and prepares a new one from the same context, never appending',async()=>{
  vi.mocked(postCommunication).mockResolvedValue(message({id:'33333333-3333-4333-8333-333333333333',body:'',textBody:null,revision:0}));
  const onChange=vi.fn();
  show(message({reusedDraft:true}),{onChange});
  fireEvent.click(screen.getByRole('button',{name:'Descartarlo y empezar de nuevo'}));
  await waitFor(()=>expect(onChange).toHaveBeenCalled());
  expect(vi.mocked(postCommunication).mock.calls[0][0]).toMatchObject({action:'prepare_general',contactId:'7',channel:'whatsapp',templateId:null,discardDraft:{id:'11111111-1111-4111-8111-111111111111',revision:4}});
  expect(onChange.mock.calls[0][0].id).toBe('33333333-3333-4333-8333-333333333333');
  expect(screen.queryByRole('group',{name:'Borrador anterior'})).toBeNull();
 });
 it('on a concurrent change (409) closes the question and explains it',async()=>{
  vi.mocked(postCommunication).mockRejectedValueOnce(new CrmApiError('El borrador cambió o ya fue utilizado.',409));
  show(message({reusedDraft:true}));
  fireEvent.click(screen.getByRole('button',{name:'Descartarlo y empezar de nuevo'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Este borrador cambió en otra ventana.');
  expect(screen.queryByRole('group',{name:'Borrador anterior'})).toBeNull();
  expect(screen.queryByRole('heading',{name:'Personalizá el mensaje'})).toBeNull();
  expect(screen.queryByRole('heading',{name:'Revisá el contenido final'})).toBeNull();
  expect(screen.queryByLabelText('Mensaje final')).toBeNull();
 });
 it('confirms without the "Abrir gestión" action when the draft has no management',async()=>{
  vi.mocked(postCommunication).mockResolvedValue(message({id:'44444444-4444-4444-8444-444444444444',purpose:'first_contact',reusedDraft:undefined}));
  show(message({reusedDraft:true,purpose:'first_contact'}));
  fireEvent.click(screen.getByRole('button',{name:'Descartarlo y empezar de nuevo'}));
  await waitFor(()=>expect(toast.success).toHaveBeenCalled());
  expect(vi.mocked(postCommunication).mock.calls[0][0]).toMatchObject({action:'prepare_general',purpose:'first_contact'});
  expect(vi.mocked(toast.success).mock.calls[0]).toEqual(['Borrador anterior descartado',expect.not.objectContaining({action:expect.anything()})]);
 });
 it('opens a fresh draft directly: on the final view when it is rendered (spec 96), on the editor otherwise',()=>{
  show(message({}));
  expect(screen.queryByRole('group',{name:'Borrador anterior'})).toBeNull();
  expect(screen.getByRole('heading',{name:'Revisá el contenido final'})).toBeTruthy();
  cleanup();show(message({textBody:null}));
  expect(screen.queryByRole('group',{name:'Borrador anterior'})).toBeNull();
  expect(screen.getByRole('heading',{name:'Personalizá el mensaje'})).toBeTruthy();
 });
});

describe('MessageComposer opened WhatsApp (spec 111: the user script confirms the send)',()=>{
 it('asks nothing and points to «Registrar comunicación»',()=>{
  show(message({status:'whatsapp_opened'}));
  expect(screen.queryByText('¿Lo enviaste?')).toBeNull();
  expect(screen.queryByRole('button',{name:'Sí, se envió'})).toBeNull();
  expect(screen.getByText(/el script confirma el envío/)).toBeTruthy();
  // Smoke 2: no «Registrar respuesta recibida» (that action does not exist); it points to «Registrar comunicación».
  expect(document.body.textContent).not.toContain('Registrar respuesta recibida');
  expect(screen.getByText(/anotalo con «Registrar comunicación»/)).toBeTruthy();
 });
});
