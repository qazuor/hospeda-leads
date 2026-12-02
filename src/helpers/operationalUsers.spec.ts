import {describe,expect,it} from 'vitest';
import {isOperationalUser} from './operationalUsers';

describe('isOperationalUser (spec 111 smoke N11)',()=>{
 it('excludes deactivated users and invitations never accepted',()=>{
  expect(isOperationalUser({deactivatedAt:null,hasPassword:true})).toBe(true);
  expect(isOperationalUser({deactivatedAt:null,hasPassword:false})).toBe(false);
  expect(isOperationalUser({deactivatedAt:new Date(),hasPassword:true})).toBe(false);
  expect(isOperationalUser({deactivatedAt:null})).toBe(true);
 });
});
