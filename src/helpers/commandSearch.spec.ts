import {describe,expect,it} from 'vitest';
import {businessCodeQuery,shortDayLabel,taskSummary} from './commandSearch';

describe('Ctrl+K task summary',()=>{
 const today='2026-12-02';
 it('labels today, tomorrow and other days with weekday and day/month',()=>{
  expect(shortDayLabel({day:today,today})).toBe('hoy');
  expect(shortDayLabel({day:'2026-12-03',today})).toBe('mañana');
  expect(shortDayLabel({day:'2026-12-04',today})).toBe('vie 4/12');
  expect(shortDayLabel({day:'2027-01-01',today})).toBe('vie 1/1');
 });
 it('summarizes pending tasks like the mockup',()=>{
  expect(taskSummary({pendingTasks:2,nextTaskDate:today,today})).toBe('2 tareas pendientes · próxima hoy');
  expect(taskSummary({pendingTasks:1,nextTaskDate:'2026-12-04',today})).toBe('1 tarea pendiente · próxima vie 4/12');
  expect(taskSummary({pendingTasks:0,nextTaskDate:null,today})).toBe('Sin tareas');
  expect(taskSummary({pendingTasks:1,nextTaskDate:'2026-11-30',today})).toBe('1 tarea pendiente · vencida desde lun 30/11');
 });
 it('reads business codes',()=>{
  expect(businessCodeQuery({q:'H1042'})).toBe('1042');
  expect(businessCodeQuery({q:' h7 '})).toBe('7');
  expect(businessCodeQuery({q:'1042'})).toBe('1042');
  expect(businessCodeQuery({q:'H0'})).toBeNull();
  expect(businessCodeQuery({q:'Hotel'})).toBeNull();
 });
});
