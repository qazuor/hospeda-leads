import {describe,expect,it} from 'vitest';
import {addDays,businessAssigneeHint,calendarCells,calendarChipText,groupTasks,monthRange,monthTitle,newTaskBlocked,parseTaskFilter,postponeBlocked,postponeDay,shiftMonth,taskDueLabel,taskGroupTitle,taskHeaderSummary,weekdayOf,whenDay} from './taskView';

// 2026-12-02 is a Wednesday.
const today='2026-12-02';

describe('taskView (Mis tareas, spec 111)',()=>{
 it('counts days and weekdays on Argentine calendar days',()=>{
  expect(addDays({day:'2026-12-31',n:1})).toBe('2027-01-01');
  expect(weekdayOf({day:today})).toBe(3);expect(weekdayOf({day:'2026-12-06'})).toBe(7);
  expect(monthTitle({month:'2026-12'})).toBe('Diciembre 2026');
  expect(shiftMonth({month:'2026-12',by:1})).toBe('2027-01');expect(shiftMonth({month:'2026-01',by:-1})).toBe('2025-12');
 });
 it('writes the due day as the mockup does',()=>{
  expect(taskDueLabel({dueDate:today,today})).toBe('Hoy');
  expect(taskDueLabel({dueDate:'2026-12-01',today})).toBe('Ayer');
  expect(taskDueLabel({dueDate:'2026-12-03',today})).toBe('Mañana');
  expect(taskDueLabel({dueDate:'2026-12-05',today})).toMatch(/^Sáb 5$/i);
  expect(taskDueLabel({dueDate:'2026-12-11',today})).toBe('11/12');
  expect(taskDueLabel({dueDate:'2026-11-20',today})).toBe('20/11');
 });
 it('groups by the server bucket in screen order and titles each group',()=>{
  const tasks=[{id:1,bucket:'later' as const},{id:2,bucket:'overdue' as const},{id:3,bucket:'today' as const},{id:4,bucket:null}];
  expect(groupTasks({tasks}).map(g=>[g.group,g.tasks.map(t=>t.id)])).toEqual([['overdue',[2]],['today',[3]],['later',[1,4]]]);
  expect(taskGroupTitle({group:'today',today})).toBe('Hoy · miércoles');
  expect(taskGroupTitle({group:'overdue',today})).toBe('Vencidas');
  expect(taskHeaderSummary({pending:8,overdue:1})).toBe('8 pendientes · 1 vencida');
  expect(taskHeaderSummary({pending:1,overdue:0})).toBe('1 pendiente');
  expect(parseTaskFilter('done')).toBe('done');expect(parseTaskFilter('x')).toBe('pending');
 });
 it('Nueva tarea: presets and the reasons «Crear» is off',()=>{
  expect(whenDay({choice:'tomorrow',today})).toBe('2026-12-03');expect(whenDay({choice:'in_1_week',today})).toBe('2026-12-09');expect(whenDay({choice:'pick',today})).toBeNull();
  const base={title:'Llamar',date:today,today,general:false,accountId:'5',admin:false,assignees:[] as string[]};
  expect(newTaskBlocked(base)).toBe('');
  expect(newTaskBlocked({...base,title:' '})).toBe('Escribí qué hay que hacer');
  expect(newTaskBlocked({...base,date:'2026-12-01'})).toBe('Elegí hoy o una fecha posterior');
  expect(newTaskBlocked({...base,accountId:null})).toBe('Elegí un negocio o marcá Tarea general');
  expect(newTaskBlocked({...base,accountId:null,general:true})).toBe('');
  expect(newTaskBlocked({...base,admin:true})).toBe('Elegí para quién es');
  expect(newTaskBlocked({...base,admin:true,assignees:'all_sellers'})).toBe('');
 });
 it('Nueva tarea with a business: only its responsible or the admin (owner decision N14)',()=>{
  const base={title:'Llamar',date:today,today,general:false,accountId:'5',admin:true,allowedAssignees:['ana@x.com','admin@x.com']};
  expect(newTaskBlocked({...base,assignees:['ana@x.com']})).toBe('');
  expect(newTaskBlocked({...base,assignees:['admin@x.com']})).toBe('');
  expect(newTaskBlocked({...base,assignees:['ana@x.com','lucia@x.com']})).toBe('Una tarea de un negocio es solo para su responsable');
  expect(newTaskBlocked({...base,assignees:'all_sellers'})).toBe('Una tarea de un negocio no puede ser para «Todos los vendedores»');
  expect(newTaskBlocked({...base,general:true,accountId:null,assignees:'all_sellers'})).toBe('');
  expect(businessAssigneeHint({hasResponsible:true,responsibleName:'Ana'})).toMatch(/^Una tarea de un negocio es para su responsable \(Ana\) o para vos\. .*Tarea general/);
  expect(businessAssigneeHint({hasResponsible:false,responsibleName:null})).toMatch(/^Este negocio no tiene responsable: la tarea queda para vos\./);
 });
 it('Posponer: presets always move the task forward and a reason is required',()=>{
  expect(postponeDay({choice:'tomorrow',today,dueDate:'2026-11-30'})).toBe('2026-12-03');
  // A task already due next week moves from its own day.
  expect(postponeDay({choice:'tomorrow',today,dueDate:'2026-12-10'})).toBe('2026-12-11');
  expect(postponeDay({choice:'pick',today,dueDate:today})).toBeNull();
  const base={reason:'no_answer',text:'',date:'2026-12-03',dueDate:today,today};
  expect(postponeBlocked(base)).toBe('');
  expect(postponeBlocked({...base,reason:null})).toBe('Elegí o escribí una razón');
  expect(postponeBlocked({...base,reason:'other'})).toBe('Elegí o escribí una razón');
  expect(postponeBlocked({...base,reason:'other',text:'ab'})).toBe('La razón tiene que tener entre 3 y 300 caracteres');
  expect(postponeBlocked({...base,date:null})).toBe('Elegí para cuándo');
  expect(postponeBlocked({...base,date:today})).toBe('Elegí una fecha posterior a la que tiene');
 });
 it('calendar: Monday–Sunday grid and short chips',()=>{
  const range=monthRange({month:'2026-12'});
  expect(range).toEqual({from:'2026-11-30',to:'2027-01-03'});
  const cells=calendarCells({...range,month:'2026-12',today});
  expect(cells).toHaveLength(35);expect(cells[0]).toEqual({day:'2026-11-30',inMonth:false,today:false});expect(cells.find(c=>c.today)?.day).toBe(today);
  expect(calendarChipText({title:'Propuesta',accountName:'Los Aromos',accountCode:'H1042'})).toBe('Propuesta · Los Aromos H1042');
  expect(calendarChipText({title:'Revisar listado general',accountName:null,accountCode:null})).toBe('Revisar listado g…');
 });
});
