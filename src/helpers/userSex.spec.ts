import {describe,expect,it} from 'vitest';
import {normalizeUserSex,userSexInput} from './userSex';
import {schema as profileSchema} from '../endpoints/profile_POST.schema';

describe('normalizeUserSex (spec 111 smoke M2)',()=>{
 it('maps legacy F/M and keeps known values',()=>{
  expect(normalizeUserSex('F')).toBe('femenino');expect(normalizeUserSex('m')).toBe('masculino');
  expect(normalizeUserSex('otro')).toBe('otro');expect(normalizeUserSex('prefiero_no_decir')).toBe('prefiero_no_decir');
 });
 it('empty is null and anything else is «prefiero_no_decir»',()=>{
  expect(normalizeUserSex(null)).toBeNull();expect(normalizeUserSex('  ')).toBeNull();expect(normalizeUserSex('X')).toBe('prefiero_no_decir');
  expect(userSexInput.parse('F')).toBe('femenino');
 });
 it('«Mis datos» saves although the stored value is a legacy «F»',()=>{
  expect(profileSchema.parse({displayName:'Ana',fullName:null,phone:null,sex:'F'}).sex).toBe('femenino');
 });
});
