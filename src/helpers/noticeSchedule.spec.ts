import {describe,expect,it} from 'vitest';
import {noticeEmailDueAt} from './noticeSchedule';

/** Argentina is UTC-3 all year: `at('2026-12-08T10:15')` is 10:15 in Argentina. */
const at=(local:string)=>new Date(`${local}:00-03:00`);

describe('noticeEmailDueAt (spec 115 §5.3)',()=>{
 it.each([
  ['2026-12-08T10:15','2026-12-08T12:15'],
  ['2026-12-08T18:59','2026-12-08T20:59'],
  ['2026-12-08T19:00','2026-12-09T08:00'],
  ['2026-12-08T23:30','2026-12-09T08:00'],
  ['2026-12-08T05:00','2026-12-08T08:00'],
  ['2026-12-08T06:30','2026-12-08T08:30'],
 ])('a notice created at %s is mailed at %s',(created,due)=>{
  // Arrange
  const createdAt=at(created);
  // Act
  const result=noticeEmailDueAt({createdAt});
  // Assert
  expect(result.toISOString()).toBe(at(due).toISOString());
 });
 it('moves across month and year ends',()=>{
  expect(noticeEmailDueAt({createdAt:at('2026-12-31T20:00')}).toISOString()).toBe(at('2027-01-01T08:00').toISOString());
  expect(noticeEmailDueAt({createdAt:at('2026-11-30T22:00')}).toISOString()).toBe(at('2026-12-01T08:00').toISOString());
 });
 it('treats exactly 21:00 as night and exactly 08:00 as day',()=>{
  expect(noticeEmailDueAt({createdAt:at('2026-12-08T18:59')}).toISOString()).toBe(at('2026-12-08T20:59').toISOString());
  expect(noticeEmailDueAt({createdAt:at('2026-12-08T19:00')}).toISOString()).toBe(at('2026-12-09T08:00').toISOString());
  expect(noticeEmailDueAt({createdAt:at('2026-12-08T05:59')}).toISOString()).toBe(at('2026-12-08T08:00').toISOString());
  expect(noticeEmailDueAt({createdAt:at('2026-12-08T06:00')}).toISOString()).toBe(at('2026-12-08T08:00').toISOString());
  expect(noticeEmailDueAt({createdAt:at('2026-12-08T06:01')}).toISOString()).toBe(at('2026-12-08T08:01').toISOString());
 });
});
