import {describe,expect,it} from 'vitest';
import {sql} from 'kysely';
import {lastContactLateral,lastContactText,nextTaskLateral} from './businessContactSummary';

const now=new Date('2026-12-02T15:00:00Z');

describe('lastContactText',()=>{
 it('says «Nunca contactado» without any contact',()=>expect(lastContactText({lastContact:null,now})).toEqual({line:'Nunca contactado',detail:null}));
 it('shows an incoming message as a reply',()=>{
  expect(lastContactText({lastContact:{kind:'inbound',at:'2026-12-02T12:00:00Z',channel:'whatsapp',how:null,outcome:null},now})).toEqual({line:'Te respondió · WhatsApp · hoy',detail:null});
 });
 it('shows an outgoing message with «Le escribiste»',()=>{
  expect(lastContactText({lastContact:{kind:'outbound',at:'2026-11-29T12:00:00Z',channel:'instagram',how:null,outcome:null},now})).toEqual({line:'Instagram · hace 3 días',detail:'Le escribiste'});
 });
 it('shows a registered communication with its outcome and the attempts from 2 no-answers',()=>{
  const call={kind:'communication' as const,at:'2026-12-01T20:00:00Z',channel:null,how:'call' as const,outcome:'no_answer' as const};
  expect(lastContactText({lastContact:call,noAnswerStreak:1,now})).toEqual({line:'Llamada · ayer',detail:'No atendió'});
  expect(lastContactText({lastContact:call,noAnswerStreak:2,now})).toEqual({line:'Llamada · ayer',detail:'No atendió · 2 intentos'});
  expect(lastContactText({lastContact:{...call,how:'in_person',outcome:'interested'},now})).toEqual({line:'En persona · ayer',detail:'Le interesa'});
  expect(lastContactText({lastContact:{...call,how:'instagram',outcome:'talked'},now})).toEqual({line:'Instagram · ayer',detail:'Hablamos'});
 });
});

describe('SQL fragments',()=>{
 it('only counts sent messages, registered communications and incoming messages that are not dismissed or voided',()=>{
  const raw=JSON.stringify(lastContactLateral({accountId:sql`a.id`}).toOperationNode());
  expect(raw).toContain('act.how IS NOT NULL');
  expect(raw).toContain("i.status NOT IN ('dismissed','voided')");
  expect(raw).not.toContain('whatsapp_opened');
  expect(raw).toContain('last_contact');
 });
 it('filters the next task by assignee only when asked',()=>{
  expect(JSON.stringify(nextTaskLateral({accountId:sql`a.id`,assigneeEmail:'ana@example.com'}).toOperationNode())).toContain('t.assigned_user_email=');
  expect(JSON.stringify(nextTaskLateral({accountId:sql`a.id`}).toOperationNode())).not.toContain('t.assigned_user_email=');
 });
});
