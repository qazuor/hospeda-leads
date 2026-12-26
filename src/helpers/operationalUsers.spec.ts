import {describe,expect,it} from 'vitest';
import {isOperationalUser,responsibleFilterUsers} from './operationalUsers';

describe('isOperationalUser (spec 111 smoke N11)',()=>{
 it('excludes deactivated users and invitations never accepted',()=>{
  expect(isOperationalUser({deactivatedAt:null,hasPassword:true})).toBe(true);
  expect(isOperationalUser({deactivatedAt:null,hasPassword:false})).toBe(false);
  expect(isOperationalUser({deactivatedAt:new Date(),hasPassword:true})).toBe(false);
  expect(isOperationalUser({deactivatedAt:null})).toBe(true);
 });
});

describe('responsibleFilterUsers',()=>{
 const users=[{email:'ana@x.test',deactivatedAt:null,hasPassword:true},{email:'baja@x.test',deactivatedAt:'2026-12-01',hasPassword:true},{email:'invitada@x.test',deactivatedAt:null,hasPassword:false}];
 it('offers only active users who accepted the invitation',()=>{expect(responsibleFilterUsers({users,applied:['all',null]}).map(u=>u.email)).toEqual(['ana@x.test']);});
 it('keeps an inactive user that the current filter already uses',()=>{expect(responsibleFilterUsers({users,applied:['baja@x.test']}).map(u=>u.email)).toEqual(['ana@x.test','baja@x.test']);});
});
