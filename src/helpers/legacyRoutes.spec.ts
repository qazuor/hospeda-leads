// @vitest-environment node
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe,expect,it} from 'vitest';
import {LEGACY_REDIRECTS,homeLegacyRedirect,legacyRedirect,myDayRedirect} from './legacyRoutes';

describe('legacy routes (spec 111 HU-17)',()=>{
 it('sends old management, Hoy and Reactivación links to their new screens',()=>{
  // Arrange / Act / Assert
  expect(legacyRedirect({pathname:'/sales/123',search:''})).toBe('/accounts');
  expect(legacyRedirect({pathname:'/opportunities',search:'?quick=x'})).toBe('/accounts');
  expect(legacyRedirect({pathname:'/my-day',search:''})).toBe('/tasks');
  expect(legacyRedirect({pathname:'/agenda',search:''})).toBe('/tasks?view=calendar');
  expect(legacyRedirect({pathname:'/reactivation',search:''})).toBe('/accounts?chip=retake');
  expect(legacyRedirect({pathname:'/library',search:''})).toBe('/sales-material');
  expect(legacyRedirect({pathname:'/earnings',search:''})).toBe('/earnings/simulator');
 });
 it('keeps the calendar view of /my-day and maps «Para retomar» to its chip',()=>{
  expect(myDayRedirect({search:'?view=calendar'})).toBe('/tasks?view=calendar');
  expect(myDayRedirect({search:'?view=retomar'})).toBe('/accounts?chip=retake');
  expect(myDayRedirect({search:'?view=otra'})).toBe('/tasks');
 });
 it('redirects /?leadId only and leaves current routes alone',()=>{
  expect(homeLegacyRedirect({search:'?leadId=7'})).toBe('/accounts');
  expect(homeLegacyRedirect({search:''})).toBeNull();
  expect(legacyRedirect({pathname:'/accounts',search:''})).toBeNull();
  expect(legacyRedirect({pathname:'/sales/1/extra',search:''})).toBeNull();
 });
 it('declares every redirect in the router',()=>{
  const main=readFileSync(fileURLToPath(new URL('../main.tsx',import.meta.url)),'utf8');
  for(const [from,to] of Object.entries(LEGACY_REDIRECTS))expect(main).toContain(`<Route path="${from}" element={<Navigate to="${to}" replace />} />`);
  expect(main).toContain('<Route path="/sales/:leadId" element={<Navigate to="/accounts" replace />} />');
  expect(main).toContain('<Route path="/my-day" element={<MyDayRedirect />} />');
  expect(main).not.toMatch(/pages\/(sale|_index|my-day|reactivation)['"]/);
 });
});
