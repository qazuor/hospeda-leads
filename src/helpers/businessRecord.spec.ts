import {describe,expect,it} from 'vitest';
import {createdTaskSentence,dncBanner,mainPersonLabel,nextTaskBanner,recordChannelState,relativeTaskDay,requestedChannel,soldPendingBanner,statusMenuOptions,statusOriginLabel,timelineLine,timelineWhen} from './businessRecord';
import type {TimelineItem} from '../endpoints/business_timeline_GET.schema';

const empty={telefono:null,whatsapp:null,perfilInstagram:null,email:null};

describe('recordChannelState',()=>{
 it('enables only the channels the business or its people have',()=>{
  // Arrange
  const account={...empty,perfilInstagram:'hotelsol'};
  const contacts=[{phone:'3447 421180',email:null},{phone:null,email:'old@example.com',deletedAt:new Date()}];
  // Act
  const state=recordChannelState({account,contacts});
  // Assert
  expect(state).toEqual({whatsapp:'',call:'',instagram:'',email:'El negocio no tiene email cargado.'});
 });
 it('turns everything off for an empty business',()=>{
  const state=recordChannelState({account:empty,contacts:[]});
  expect(Object.values(state).every(Boolean)).toBe(true);
 });
});

describe('requestedChannel',()=>{
 it('reads ?contact= and ?register= and ignores unknown values',()=>{
  expect(requestedChannel({params:new URLSearchParams('contact=instagram')})).toEqual({contact:'instagram',register:null});
  expect(requestedChannel({params:new URLSearchParams('register=call')})).toEqual({contact:null,register:'call'});
  expect(requestedChannel({params:new URLSearchParams('contact=fax&register=email')})).toEqual({contact:null,register:null});
 });
});

describe('mainPersonLabel',()=>{
 it('prefers the primary person and shows her role in lower case',()=>{
  expect(mainPersonLabel({contacts:[{name:'Ana',position:null,isPrimary:false},{name:'Carlos',position:'Dueño',isPrimary:true}]})).toBe('Carlos (dueño)');
  expect(mainPersonLabel({contacts:[]})).toBeNull();
 });
});

describe('next task',()=>{
 it('describes the due day in words',()=>{
  expect(relativeTaskDay({day:'2026-12-02',today:'2026-12-02'})).toBe('hoy');
  expect(relativeTaskDay({day:'2026-12-03',today:'2026-12-02'})).toBe('mañana');
  expect(relativeTaskDay({day:'2026-12-01',today:'2026-12-02'})).toBe('ayer (vencida)');
  expect(relativeTaskDay({day:'2026-11-30',today:'2026-12-02'})).toBe('vencida desde lun 30/11');
  expect(relativeTaskDay({day:'2026-12-04',today:'2026-12-02'})).toBe('vie 4/12');
 });
 it('takes the first task and counts the rest (+N)',()=>{
  const banner=nextTaskBanner({tasks:[{dueDate:'2026-11-30',title:'a'},{dueDate:'2026-12-05',title:'b'},{dueDate:'2026-12-06',title:'c'}],today:'2026-12-02'});
  expect(banner).toMatchObject({more:2,overdue:true,task:{title:'a'}});
  expect(nextTaskBanner({tasks:[],today:'2026-12-02'})).toBeNull();
 });
});

describe('timelineWhen',()=>{
 it('uses Argentine time and relative days',()=>{
  const now=new Date('2026-12-02T15:00:00Z');
  expect(timelineWhen({at:'2026-12-02T13:42:00Z',now})).toBe('hoy 10:42');
  expect(timelineWhen({at:'2026-12-01T12:15:00Z',now})).toBe('ayer 09:15');
  expect(timelineWhen({at:'2025-10-03T12:00:00Z',now})).toBe('3/10/2025');
 });
 it('treats 01:00 UTC as the previous Argentine day',()=>{
  expect(timelineWhen({at:'2026-12-02T01:00:00Z',now:new Date('2026-12-02T15:00:00Z')})).toBe('ayer 22:00');
 });
});

describe('timelineLine',()=>{
 it('marks assistant writes with «vía asistente», keeping hidden actor names hidden',()=>{
  const line=(item:Record<string,unknown>)=>timelineLine({item:item as unknown as TimelineItem}).subtitle;
  expect(line({kind:'business_created',actorName:'Ana',viaAssistant:true})).toBe('Ana · vía asistente');
  expect(line({kind:'business_created',actorName:null,viaAssistant:true})).toBe('vía asistente');
  expect(line({kind:'person',added:true,personName:null,actorName:null,viaAssistant:true})).toBe('vía asistente');
  expect(line({kind:'data_updated',fields:['telefono'],actorName:'Ana',viaAssistant:true})).toBe('Ana · vía asistente');
  expect(line({kind:'assignment',fromName:'Ana',toName:'Bea',viaAssistant:true})).toBe('Antes: Ana · vía asistente');
  expect(line({kind:'assignment',fromName:null,toName:'Bea',viaAssistant:true})).toBe('vía asistente');
  expect(line({kind:'business_created',actorName:'Ana',viaAssistant:false})).toBe('Ana');
  expect(line({kind:'data_updated',fields:['telefono'],actorName:null})).toBeNull();
  expect(line({kind:'assignment',fromName:'Ana',toName:'Bea'})).toBe('Antes: Ana');
 });
 it('labels status changes by origin without naming the admin',()=>{
  expect(statusOriginLabel({origin:'automatic'})).toBe('Automático, al registrar la comunicación');
  expect(statusOriginLabel({origin:'seller',actorName:'Ana'})).toBe('Cambiado a mano por Ana');
  expect(statusOriginLabel({origin:'admin',actorName:'Leandro'})).toBe('Cambiado por el admin');
  expect(statusOriginLabel({origin:'sale_rejected',reason:' Sin pago '})).toBe('Rechazado por el admin: Sin pago');
 });
 it('says which data an «Editar» changed (smoke 2)',()=>{
  expect(timelineLine({item:{id:'j',at:new Date(),kind:'data_updated',fields:['telefono','perfilInstagram'],actorName:'Ana'}}).title).toBe('Datos actualizados: Teléfono, Instagram');
 });
 it('maps a communication, a referral and a note from the admin',()=>{
  const communication=timelineLine({item:{kind:'communication',how:'call',outcome:'no_answer',note:null,byAdmin:true,actorName:null} as unknown as TimelineItem});
  expect(communication).toMatchObject({tone:'call',title:'Llamaste',subtitle:'Registrado por el admin'});
  expect(timelineLine({item:{kind:'communication',how:'instagram',outcome:'talked',note:null,byAdmin:false,actorName:'Ana'} as unknown as TimelineItem})).toMatchObject({tone:'instagram',title:'Hablaron por Instagram',tag:'Hablamos'});
  expect(timelineLine({item:{kind:'referral',referred:true} as unknown as TimelineItem}).title).toBe('Derivado al admin');
  expect(timelineLine({item:{kind:'note',body:'Hola',byAdmin:true,authorName:'Leandro'} as unknown as TimelineItem}).subtitle).toBe('Del admin');
 });
 it('maps business created and person added/edited (smoke N4)',()=>{
  expect(timelineLine({item:{kind:'business_created',actorName:'Ana'} as unknown as TimelineItem})).toMatchObject({title:'Negocio cargado',subtitle:'Ana'});
  expect(timelineLine({item:{kind:'person',added:true,personName:'Carla',actorName:null} as unknown as TimelineItem})).toMatchObject({title:'Persona agregada: Carla',subtitle:null});
  expect(timelineLine({item:{kind:'person',added:false,personName:null,actorName:'Ana'} as unknown as TimelineItem}).title).toBe('Persona editada');
 });
});

describe('statusMenuOptions',()=>{
 it('never offers Cliente to a seller and disables the current status',()=>{
  const {options,locked}=statusMenuOptions({status:'contacted',admin:false});
  expect(locked).toBe(false);
  expect(options.map(o=>o.status)).toEqual(['new','contacted','in_conversation','interested','sold_pending','not_interested']);
  expect(options.find(o=>o.status==='contacted')?.disabled).toBe(true);
 });
 it('locks a seller out of Aceptó and Cliente',()=>{
  expect(statusMenuOptions({status:'sold_pending',admin:false}).options.every(o=>o.disabled)).toBe(true);
  expect(statusMenuOptions({status:'client',admin:false}).locked).toBe(true);
 });
 it('never offers Aceptó to an admin on En prueba (a sale cannot start there)',()=>{
  const {options}=statusMenuOptions({status:'trial',admin:true});
  expect(options.map(o=>o.status)).toEqual(['new','contacted','in_conversation','interested','trial','client','not_interested']);
  expect(options.find(o=>o.status==='trial')?.disabled).toBe(true);
  expect(statusMenuOptions({status:'trial',admin:false}).locked).toBe(true);
 });
 it('lets an admin pick anything, Cliente included',()=>{
  const {options,locked}=statusMenuOptions({status:'sold_pending',admin:true});
  expect(locked).toBe(false);
  expect(options.filter(o=>!o.disabled).map(o=>o.status)).toContain('client');
  expect(options.map(o=>o.status)).not.toContain('trial');
 });
 it('offers En prueba to an admin only (spec 113)',()=>{
  expect(statusMenuOptions({status:'interested',admin:true}).options.map(o=>o.status)).toEqual(['new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested']);
  expect(statusMenuOptions({status:'interested',admin:false}).options.map(o=>o.status)).not.toContain('trial');
 });
});

describe('banners',()=>{
 it('explains a sale waiting for the admin',()=>{
  const banner=soldPendingBanner({soldAt:'2026-11-27T15:00:00Z',previousStatus:'interested',now:new Date('2026-12-02T15:00:00Z')});
  expect(banner.title).toContain('el viernes 27/11');
  expect(banner.detail).toContain('Interesado');
 });
 it('adds the No contactar day only when it is known',()=>{
  expect(dncBanner({since:'2026-11-20T15:00:00Z'}).title).toContain('(20/11)');
  expect(dncBanner({since:null}).title).not.toContain('(');
 });
});

describe('actor-aware copy (smoke 3 m1)',()=>{
 it('says «Te agendamos» only for the actor\'s own task',()=>{
  expect(createdTaskSentence({task:{title:'Llamar',dueDate:'2026-12-04',forActor:true}})).toMatch(/^Te agendamos “Llamar” para el /);
  expect(createdTaskSentence({task:{title:'Llamar',dueDate:'2026-12-04'}})).toMatch(/^Te agendamos /);
  expect(createdTaskSentence({task:{title:'Preguntarle cómo le va',dueDate:'2026-12-04',forActor:false}})).toMatch(/^Le quedó agendada al responsable “Preguntarle cómo le va” para el /);
 });
 it('does not tell the admin about «tus ganancias» on a seller\'s pending sale',()=>{
  const now=new Date('2026-12-02T15:00:00Z');
  const admin=soldPendingBanner({soldAt:now,previousStatus:'interested',now,mine:false,sellerName:'Vendedora Test'});
  expect(admin.title).not.toMatch(/tus ganancias|Marcaste/);
  expect(admin.title).toMatch(/Vendedora Test/);
  expect(soldPendingBanner({soldAt:now,previousStatus:'interested',now,mine:true,markedByMe:false}).title).toMatch(/^El admin marcó que este negocio aceptó hoy\./);
  expect(soldPendingBanner({soldAt:now,previousStatus:'interested',now}).title).toMatch(/^Marcaste/);
 });
});


describe('smoke 3 history lines',()=>{
 it('shows archive, cancelled tasks and channel attempts, never an attempt as a contact (m5, C11)',()=>{
  const at=new Date('2026-12-02T15:00:00Z');
  expect(timelineLine({item:{id:'a',at,kind:'archived',archived:true,reason:'Cerró por temporada',actorName:null,byAdmin:true}}).title).toBe('Negocio archivado');
  expect(timelineLine({item:{id:'a',at,kind:'archived',archived:true,reason:'Cerró por temporada',actorName:null,byAdmin:true}}).subtitle).toBe('Por el admin');
  expect(timelineLine({item:{id:'u',at,kind:'archived',archived:false,reason:null,actorName:'Ana',byAdmin:false}}).title).toBe('Negocio desarchivado');
  expect(timelineLine({item:{id:'t',at,kind:'task_cancelled',taskId:'9',title:'Volver a contactar',reason:'El negocio se archivó'}})).toMatchObject({title:'Tarea cancelada: Volver a contactar',text:'El negocio se archivó'});
  const attempt=timelineLine({item:{id:'w',at,kind:'channel_opened',channel:'whatsapp',actorName:'Ana'}});
  expect(attempt.title).toBe('WhatsApp abierto · envío no confirmado');
  expect(attempt.subtitle).toBe('Intento: no cuenta como contacto');
 });
});
