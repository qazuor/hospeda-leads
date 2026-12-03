import {describe,expect,it} from 'vitest';
import {recentActivityActor,recentActivityText,recentRegisteredContact,type RecentActivity} from './recentContact';

const now=new Date('2026-12-02T15:00:00Z').getTime();
const hoursAgo=(h:number)=>new Date(now-h*3600000);
const activity=(over:Partial<RecentActivity>):RecentActivity=>({id:'1',how:'call',outcome:'talked',occurredAt:hoursAgo(2),contactIds:[],byViewer:true,...over});

describe('«Contacto reciente» from registered communications (owner decision 2026-12-02)',()=>{
 it('counts a registration inside the window and ignores older ones',()=>{
  expect(recentRegisteredContact({activities:[activity({})],channel:'whatsapp',contactId:null,hours:72,now})?.id).toBe('1');
  expect(recentRegisteredContact({activities:[activity({occurredAt:hoursAgo(80)})],channel:'whatsapp',contactId:null,hours:72,now})).toBeNull();
 });
 it('matches the channel only when the registration was on a channel, and the person when both name one',()=>{
  expect(recentRegisteredContact({activities:[activity({how:'instagram'})],channel:'whatsapp',contactId:null,hours:72,now})).toBeNull();
  expect(recentRegisteredContact({activities:[activity({how:'whatsapp'})],channel:'whatsapp',contactId:null,hours:72,now})?.how).toBe('whatsapp');
  expect(recentRegisteredContact({activities:[activity({how:'in_person'})],channel:'email',contactId:null,hours:72,now})?.how).toBe('in_person');
  expect(recentRegisteredContact({activities:[activity({contactIds:['22']})],channel:'whatsapp',contactId:'21',hours:72,now})).toBeNull();
  expect(recentRegisteredContact({activities:[activity({contactIds:['21']})],channel:'whatsapp',contactId:'21',hours:72,now})?.id).toBe('1');
 });
 it('picks the newest and words it without names',()=>{
  const found=recentRegisteredContact({activities:[activity({id:'old',occurredAt:hoursAgo(10)}),activity({id:'new',how:'whatsapp',outcome:'no_answer',byViewer:false,occurredAt:hoursAgo(1)})],channel:'whatsapp',contactId:null,hours:72,now})!;
  expect(found.id).toBe('new');
  expect([recentActivityActor({activity:found}),recentActivityText({activity:found})]).toEqual(['Otra persona del equipo registró','WhatsApp · no atendió']);
  expect(recentActivityActor({activity:{byViewer:true}})).toBe('Vos registraste');
 });
});
