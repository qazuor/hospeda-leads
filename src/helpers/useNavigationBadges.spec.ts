// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {badgeText,navigationBadgeCounts,roleLabel} from './useNavigationBadges';

describe('navigation badges and role line (spec 111 §Navegación)',()=>{
 it('adds overdue and today tasks, counts businesses with replies and pending review items',()=>{
  // Arrange
  const home={stats:{contactedThisWeek:0,contactedLastWeek:0,interested:0,clients:0,clientsPending:0,tasksToday:2,tasksOverdue:1},shortcuts:{replied:4,today:0,never:0,interested:0}};
  // Act / Assert
  expect(navigationBadgeCounts({home,reviewCount:3})).toEqual({tasks:3,inbox:4,review:3,hospeda:0});
  expect(navigationBadgeCounts({home,reviewCount:3,hospedaPending:2})).toEqual({tasks:3,inbox:4,review:5,hospeda:2});
  expect(navigationBadgeCounts({})).toEqual({tasks:0,inbox:0,review:0,hospeda:0});
 });
 it('hides empty badges and caps long ones',()=>{
  expect(badgeText({count:0})).toBeNull();expect(badgeText({count:7})).toBe('7');expect(badgeText({count:140})).toBe('99+');
 });
 it('names the role from the user sex, defaulting to Vendedor',()=>{
  expect(roleLabel({role:'admin',sex:'femenino'})).toBe('Admin');
  expect(roleLabel({role:'user',sex:'femenino'})).toBe('Vendedora');
  expect(roleLabel({role:'user',sex:'masculino'})).toBe('Vendedor');
  expect(roleLabel({role:'user',sex:null})).toBe('Vendedor');
 });
});
