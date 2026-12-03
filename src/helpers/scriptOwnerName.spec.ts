import {describe,expect,it} from 'vitest';
import {scriptOwnerName} from './scriptOwnerName';

const seller={email:'ana@example.com',role:'user' as const},admin={email:'admin@example.com',role:'admin' as const};
describe('scriptOwnerName (privacy, spec 111)',()=>{
 it('shows names only to admins and to the responsible herself',()=>{
  expect(scriptOwnerName({viewer:admin,assignedUserEmail:'beto@example.com',ownerName:'Beto',ownerRole:'user'})).toBe('Beto');
  expect(scriptOwnerName({viewer:seller,assignedUserEmail:seller.email,ownerName:'Ana',ownerRole:'user'})).toBe('Ana');
 });
 it('gives a seller neutral labels for anybody else',()=>{
  expect(scriptOwnerName({viewer:seller,assignedUserEmail:'beto@example.com',ownerName:'Beto',ownerRole:'user'})).toBe('Otro vendedor');
  expect(scriptOwnerName({viewer:seller,assignedUserEmail:admin.email,ownerName:'Leandro',ownerRole:'admin'})).toBe('El admin');
  expect(scriptOwnerName({viewer:seller,assignedUserEmail:null,ownerName:null,ownerRole:null})).toBeNull();
 });
});
