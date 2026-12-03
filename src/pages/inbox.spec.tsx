import {describe,expect,it} from 'vitest';
import {inboxFilters,inboxListQuery} from './inbox';
import {conversationLockReason,conversationNoteLockReason,conversationPerson} from '../components/inbox/InboxConversation';
import type {CommercialDetail} from '../endpoints/commercial.schema';
import type {InboxEvent} from '../components/inbox/inboxTypes';

const detail=(over:Partial<CommercialDetail['account']>={},canModify=true)=>({canModify,account:{doNotContact:false,archivedAt:null,...over},contacts:[{id:'1',name:'Marta',isPrimary:true,deletedAt:null}]}) as unknown as CommercialDetail;

describe('Bandeja (spec 111 D16)',()=>{
 it('maps the list filters to the server request',()=>{
  expect(inboxFilters).toEqual(['all','unread','whatsapp','social','email']);
  expect(inboxListQuery({filter:'unread'})).toEqual({filter:'unread'});
  expect(inboxListQuery({filter:'all'})).toEqual({filter:'all'});
  expect(inboxListQuery({filter:'social'})).toEqual({filter:'all',channel:'social'});
 });
 it('locks writing for No contactar (sellers), archived and someone else\'s businesses',()=>{
  expect(conversationLockReason({detail:detail(),admin:false})).toBe('');
  expect(conversationLockReason({detail:detail({doNotContact:true}),admin:false})).not.toBe('');
  expect(conversationLockReason({detail:detail({doNotContact:true}),admin:true})).toBe('');
  expect(conversationLockReason({detail:detail({archivedAt:new Date()} as never,false),admin:false})).toMatch(/archivado/);
  expect(conversationLockReason({detail:detail({},false),admin:false})).toBe('Solo su responsable o un admin puede registrar en este negocio.');
 });
 it('keeps «Nota» open on No contactar: a note is not a contact (owner decision N15)',()=>{
  const dnc={...detail({doNotContact:true},false),canAddNote:true} as CommercialDetail;
  expect(conversationLockReason({detail:dnc,admin:false})).not.toBe('');
  expect(conversationNoteLockReason({detail:dnc})).toBe('');
  expect(conversationNoteLockReason({detail:{...detail({archivedAt:new Date()} as never,false),canAddNote:false} as CommercialDetail})).toMatch(/archivado/);
  expect(conversationNoteLockReason({detail:{...detail({},false),canAddNote:false} as CommercialDetail})).toMatch(/agregar notas/);
 });
 it('names the person of the newest incoming message, else the main person',()=>{
  const events=[{kind:'in',fromName:'Juan',fromAddress:'juan@x.com',channel:'email'},{kind:'out',channel:'whatsapp'}] as unknown as InboxEvent[];
  expect(conversationPerson({events,detail:detail()})).toEqual({person:'Juan',address:'juan@x.com',channel:'whatsapp'});
  expect(conversationPerson({events:[],detail:detail()}).person).toContain('Marta');
 });
});
