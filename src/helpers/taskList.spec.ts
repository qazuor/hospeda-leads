import {describe,expect,it} from 'vitest';
import {isoWeekday,monthGrid,postponeError,taskBucketFor,taskContext,weekEnd} from './taskList';

describe('task list weeks',()=>{
 it('computes ISO weekdays and the closing Sunday',()=>{
  expect(isoWeekday({day:'2026-12-07'})).toBe(1);
  expect(isoWeekday({day:'2026-12-06'})).toBe(7);
  expect(weekEnd({day:'2026-12-02'})).toBe('2026-12-06');
  expect(weekEnd({day:'2026-12-06'})).toBe('2026-12-06');
  expect(weekEnd({day:'2026-12-31'})).toBe('2027-01-03');
 });
 it('groups pending tasks into Vencidas, Hoy, Esta semana and Más adelante',()=>{
  const today='2026-12-02';
  expect(taskBucketFor({dueDate:'2026-12-01',today})).toBe('overdue');
  expect(taskBucketFor({dueDate:today,today})).toBe('today');
  expect(taskBucketFor({dueDate:'2026-12-06',today})).toBe('this_week');
  expect(taskBucketFor({dueDate:'2026-12-07',today})).toBe('later');
  expect(taskBucketFor({dueDate:'2026-12-07',today:'2026-12-06'})).toBe('later');
 });
 it('makes a timed task overdue once its hour passed today',()=>{
  const now=new Date('2026-12-02T15:00:00Z');
  expect(taskBucketFor({dueDate:'2026-12-02',dueAt:new Date('2026-12-02T14:00:00Z'),today:'2026-12-02',now})).toBe('overdue');
  expect(taskBucketFor({dueDate:'2026-12-02',dueAt:new Date('2026-12-02T16:00:00Z'),today:'2026-12-02',now})).toBe('today');
 });
 it('covers a month with whole Monday–Sunday weeks, across years',()=>{
  expect(monthGrid({month:'2026-12'})).toEqual({from:'2026-11-30',to:'2027-01-03'});
  expect(monthGrid({month:'2027-02'})).toEqual({from:'2027-02-01',to:'2027-02-28'});
  expect(monthGrid({month:'2028-02'})).toEqual({from:'2028-01-31',to:'2028-03-05'});
 });
});

describe('task context',()=>{
 it('explains automatic tasks and never manual ones',()=>{
  expect(taskContext({kind:'next_contact',noAnswerStreak:2,createdDay:'2026-12-01'})).toBe('no atendió 2 veces');
  expect(taskContext({kind:'next_contact',noAnswerStreak:1,createdDay:'2026-12-01'})).toBe('no atendió');
  expect(taskContext({kind:'next_contact',noAnswerStreak:0,createdDay:'2026-12-01'})).toBeNull();
  expect(taskContext({kind:'sold_followup',noAnswerStreak:0,createdDay:'2026-12-01'})).toBe('se creó sola al marcar que aceptó');
  expect(taskContext({kind:'retake',noAnswerStreak:0,createdDay:'2026-03-10'})).toBe('no le interesaba en marzo');
  expect(taskContext({kind:'manual',noAnswerStreak:3,createdDay:'2026-03-10'})).toBeNull();
 });
});

describe('postpone validation',()=>{
 const base={dueDate:'2026-12-02',today:'2026-12-02',date:'2026-12-03'} as const;
 it('requires a text only with «Otro» and bounds it when written',()=>{
  expect(postponeError({...base,reasonCode:'other'})).toBe('Elegí o escribí una razón.');
  expect(postponeError({...base,reasonCode:'other',reasonText:'  '})).toBe('Elegí o escribí una razón.');
  expect(postponeError({...base,reasonCode:'other',reasonText:'Se fue de viaje'})).toBeNull();
  expect(postponeError({...base,reasonCode:'no_answer'})).toBeNull();
  expect(postponeError({...base,reasonCode:'no_answer',reasonText:'ok'})).toContain('entre 3 y 300');
  expect(postponeError({...base,reasonCode:'no_answer',reasonText:'x'.repeat(301)})).toContain('entre 3 y 300');
 });
 it('only moves forward, never before today',()=>{
  expect(postponeError({...base,reasonCode:'no_answer',date:'2026-12-02'})).toContain('posterior');
  expect(postponeError({...base,reasonCode:'no_answer',date:'2026-12-01'})).toContain('hoy o una fecha posterior');
  expect(postponeError({reasonCode:'not_reached',dueDate:'2026-11-20',today:'2026-12-02',date:'2026-12-02'})).toBeNull();
 });
});
