// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {daysFromToday,greetingDate,homeTaskTag,messagePreview,shortAgo,unreadText,HOME_AGENDA_TITLE} from './homeView';

// 2026-12-02 12:00 in Argentina (UTC-3), a Wednesday.
const now=new Date('2026-12-02T15:00:00Z');

describe('Inicio presentation rules (spec 111 tablero 1, M1)',()=>{
 it('greets with the long Argentine date, capitalised',()=>{
  // Act
  const text=greetingDate({now});
  // Assert
  expect(text).toMatch(/^Miércoles 2 de diciembre$/);
  expect(greetingDate({now:new Date('2026-12-03T02:30:00Z')})).toMatch(/^Miércoles 2/);
 });
 it('counts calendar days from the Argentine today',()=>{
  expect(daysFromToday({day:'2026-12-02',now})).toBe(0);expect(daysFromToday({day:'2026-12-01',now})).toBe(-1);expect(daysFromToday({day:'2026-12-05',now})).toBe(3);
 });
 it('tags tasks as overdue, today or tomorrow',()=>{
  expect(homeTaskTag({bucket:'overdue',dueDate:'2026-12-01',now})).toEqual({tone:'late',text:'Vencida · ayer'});
  expect(homeTaskTag({bucket:'overdue',dueDate:'2026-11-28',now})).toEqual({tone:'late',text:'Vencida · hace 4 días'});
  expect(homeTaskTag({bucket:'today',dueDate:'2026-12-02',now})).toEqual({tone:'today',text:'Hoy'});
  expect(homeTaskTag({bucket:'tomorrow',dueDate:'2026-12-03',now})).toEqual({tone:'plain',text:'Mañana'});
 });
 it('says how long ago a message arrived in short words',()=>{
  expect(shortAgo({at:new Date('2026-12-02T14:40:00Z'),now})).toBe('hace 20 min');
  expect(shortAgo({at:new Date('2026-12-02T13:30:00Z'),now})).toBe('hace 1 h');
  expect(shortAgo({at:new Date('2026-12-02T14:59:40Z'),now})).toBe('recién');
  expect(shortAgo({at:new Date('2026-12-01T20:00:00Z'),now})).toBe('ayer');
  expect(shortAgo({at:new Date('2026-11-30T15:00:00Z'),now})).toBe('lun');
  expect(shortAgo({at:'2026-11-12T15:00:00Z',now})).toBe('12/11');
 });
 it('names unread counts and previews the last text',()=>{
  expect(unreadText({count:0})).toBeNull();expect(unreadText({count:1})).toBe('1 nuevo');expect(unreadText({count:3})).toBe('3 nuevos');
  expect(messagePreview({text:'Dale,  mandame\nel plan',outgoing:false})).toBe('“Dale, mandame el plan”');
  expect(messagePreview({text:'Te paso la propuesta',outgoing:true})).toBe('Vos: Te paso la propuesta');
  expect(messagePreview({text:'  ',outgoing:false})).toBe('Sin texto');
 });
});

describe('Inicio agenda title (smoke 2)',()=>{
 it('names tomorrow, because tomorrow\'s tasks are listed there',()=>{
  expect(HOME_AGENDA_TITLE).toBe('Para hoy y mañana');
  expect(homeTaskTag({bucket:'tomorrow',dueDate:'2026-12-03'}).text).toBe('Mañana');
 });
});
