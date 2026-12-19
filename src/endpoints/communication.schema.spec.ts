import {describe,expect,it} from 'vitest';
import {communicationMutation,restartDraftRequest,type PreparedMessage} from './communication.schema';

const draft=(over:Partial<PreparedMessage>):PreparedMessage=>({id:'11111111-1111-4111-8111-111111111111',accountId:'5',contactId:'7',channel:'whatsapp',recipient:'+5493442000002',recipientName:'Ana',subject:'',body:'Hola',htmlBody:null,textBody:null,templateSnapshot:{id:3},ownerEmail:'seller@example.com',activityId:null,outboxId:null,taskId:null,status:'draft',revision:4,lastInteractionAt:null,lastActorEmail:null,createdAt:new Date('2026-10-01T12:00:00Z'),updatedAt:new Date('2026-10-01T12:00:00Z'),purpose:'first_contact',otherPurpose:null,reusedDraft:true,...over});
const newId='22222222-2222-4222-8222-222222222222';

describe('restartDraftRequest (spec 111: always prepare_general)',()=>{
 it('rebuilds a draft with the same business, recipient, purpose and model, discarding the old revision',()=>{
  const request=restartDraftRequest(draft({}),newId);
  expect(request).toEqual({action:'prepare_general',id:newId,accountId:'5',contactId:'7',channel:'whatsapp',purpose:'first_contact',otherPurpose:null,templateId:'3',discardDraft:{id:draft({}).id,revision:4}});
  expect(communicationMutation.parse(request)).toEqual(request);
 });
 it('keeps an «other» purpose with its detail and a free message',()=>{
  const request=restartDraftRequest(draft({contactId:null,channel:'email',purpose:'other',otherPurpose:'Saludo',templateSnapshot:null}),newId);
  expect(request).toEqual({action:'prepare_general',id:newId,accountId:'5',contactId:null,channel:'email',purpose:'other',otherPurpose:'Saludo',templateId:null,discardDraft:{id:draft({}).id,revision:4}});
  expect(communicationMutation.parse(request)).toEqual(request);
 });
 it('falls back to «other · Contacto anterior» for a legacy draft without a valid purpose',()=>{
  expect(restartDraftRequest(draft({purpose:null}),newId)).toMatchObject({purpose:'other',otherPurpose:'Contacto anterior'});
  expect(restartDraftRequest(draft({purpose:'context'}),newId)).toMatchObject({purpose:'other',otherPurpose:'Contacto anterior'});
 });
});

describe('communicationMutation prepare_general',()=>{
 const base={action:'prepare_general',id:newId,accountId:'5',contactId:null,channel:'whatsapp',purpose:'first_contact',otherPurpose:null,templateId:null} as const;
 it('requires the purpose and the business',()=>{
  expect(communicationMutation.parse(base)).toMatchObject(base);
  const {purpose:_purpose,...withoutPurpose}=base;
  expect(communicationMutation.safeParse(withoutPurpose).success).toBe(false);
  const {accountId:_account,...withoutAccount}=base;
  expect(communicationMutation.safeParse(withoutAccount).success).toBe(false);
 });
 it('rejects the retired verification purpose with a readable message (2026-12-19)',()=>{
  const result=communicationMutation.safeParse({...base,purpose:'verification'});
  expect(result.success).toBe(false);
  if(!result.success)expect(result.error.issues[0].message).toBe('Ese propósito ya no está disponible. Elegí otro.');
 });
 it('requires the draft revision on discardDraft so a concurrent change is detected',()=>{
  expect(()=>communicationMutation.parse({...base,discardDraft:{id:draft({}).id}})).toThrow();
  expect(communicationMutation.parse({...base,discardDraft:{id:draft({}).id,revision:4}})).toMatchObject({discardDraft:{revision:4}});
 });
 it('drops a legacy management id',()=>{
  expect(communicationMutation.parse({...base,leadId:'9'})).not.toHaveProperty('leadId');
 });
});

describe('communicationMutation removed actions (spec 111)',()=>{
 it.each(['prepare','outcome','response_create','response_correct','interaction_correct'])('rejects %s',action=>{
  expect(communicationMutation.safeParse({action,id:newId,leadId:'9',accountId:'5',contactId:null,channel:'whatsapp',templateId:null}).success).toBe(false);
 });
 it('requires the business on restrict',()=>{
  expect(communicationMutation.safeParse({action:'restrict',channel:'email',contactId:null,reason:'Pidió no recibir emails'}).success).toBe(false);
 });
});

describe('communicationMutation sales material actions (spec 89 §8.1)',()=>{
 const id='11111111-1111-4111-8111-111111111111',other='33333333-3333-4333-8333-333333333333';
 it('accepts material_add, material_remove and material_attach on a draft revision',()=>{
  expect(communicationMutation.parse({action:'material_add',id,revision:4,materialId:other,attach:true})).toEqual({action:'material_add',id,revision:4,materialId:other,attach:true});
  expect(communicationMutation.parse({action:'material_remove',id,revision:4,shareId:other,taskId:'8'})).toEqual({action:'material_remove',id,revision:4,shareId:other});
  expect(communicationMutation.parse({action:'material_attach',id,revision:4,shareId:other,attach:false})).toMatchObject({attach:false});
 });
 it('requires the revision, a uuid material and an explicit attach choice',()=>{
  expect(()=>communicationMutation.parse({action:'material_add',id,materialId:other,attach:false})).toThrow();
  expect(()=>communicationMutation.parse({action:'material_add',id,revision:4,materialId:'7',attach:false})).toThrow();
  expect(()=>communicationMutation.parse({action:'material_add',id,revision:4,materialId:other})).toThrow();
  expect(()=>communicationMutation.parse({action:'material_attach',id,revision:4,shareId:other})).toThrow();
 });
 it('retries without attachments with a new draft id and the refused message',()=>{
  expect(communicationMutation.parse({action:'material_retry_without_attachments',id:other,messageId:id})).toEqual({action:'material_retry_without_attachments',id:other,messageId:id});
  expect(()=>communicationMutation.parse({action:'material_retry_without_attachments',id:other})).toThrow();
 });
});
