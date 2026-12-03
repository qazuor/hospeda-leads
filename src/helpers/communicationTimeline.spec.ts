import {describe,expect,it} from 'vitest';
import type {Message} from '../endpoints/communication.schema';
import {INSTAGRAM_WAITING_HINT,INSTAGRAM_WAITING_STATUS,sentStatusLabel} from './communicationTimeline';

const at=(day:number,hour=12)=>new Date(`2026-10-${String(day).padStart(2,'0')}T${String(hour).padStart(2,'0')}:00:00-03:00`);
const message=(over:Partial<Message>&{id:string}):Message=>({accountId:'5',contactId:null,channel:'whatsapp',recipient:'+5493442000000',recipientName:'Julia',subject:'',body:'',htmlBody:null,textBody:'Hola',templateSnapshot:null,ownerEmail:'leo@example.com',activityId:null,outboxId:null,taskId:null,status:'manual_sent',revision:1,lastInteractionAt:at(1),lastActorEmail:null,createdAt:at(1),updatedAt:at(1),...over});

describe('sent status labels (spec 111: the conversation lives in the Bandeja)',()=>{
 it('labels WhatsApp user-script confirmations by source while preserving manual and Instagram labels',()=>{
  expect(sentStatusLabel(message({id:'wa',externalId:'wamid.1',confirmationSource:'userscript'}))).toBe('Enviado · confirmado por el script de WhatsApp');
  expect(sentStatusLabel(message({id:'linked-manual',externalId:'wamid.2',confirmationSource:'manual'}))).toBe('Envío confirmado manualmente');
  expect(sentStatusLabel(message({id:'manual',externalId:null}))).toBe('Envío confirmado manualmente');
  expect(sentStatusLabel(message({id:'ig',channel:'social',destinationDetail:'instagram',externalId:'mid.1',confirmationSource:'instagram'}))).toBe('Enviado · confirmado por Instagram');
 });
 it('is honest about unconfirmed opens and names the Instagram echo',()=>{
  expect(sentStatusLabel({channel:'whatsapp',ownerEmail:'leo@example.com',status:'whatsapp_opened'})).toBe('WhatsApp abierto · envío no confirmado');
  expect(sentStatusLabel({channel:'social',ownerEmail:'instagram@hospeda',status:'manual_sent'})).toBe('Enviado desde la app de Instagram de Hospeda · registrado automáticamente');
  expect(sentStatusLabel({channel:'social',ownerEmail:'leo@example.com',status:'manual_sent'})).toBe('Envío confirmado manualmente');
 });
 it('explains the Instagram wait without asking for a manual confirmation',()=>{
  expect(INSTAGRAM_WAITING_STATUS).toBe('Esperando que Instagram confirme el envío…');
  expect(INSTAGRAM_WAITING_HINT).not.toMatch(/Sí, se envió/);
 });
});
