import {describe,expect,it} from 'vitest';
import {editDuplicateBlock,type DuplicateCandidate} from './businessDuplicateMatch';

const candidate=(over:Partial<DuplicateCandidate>):DuplicateCandidate=>({id:'12',code:'H12',name:'Hotel Sol',city:'Colón',relation:'other',score:1,reason:'phone',nameMatch:false,doNotContact:false,...over} as DuplicateCandidate);

describe('editDuplicateBlock (smoke 3 M2)',()=>{
 it('ignores the edited business itself and name-only matches',()=>{
  expect(editDuplicateBlock({candidates:[candidate({id:'5'}),candidate({id:'13',reason:'name'})],accountId:'5',admin:false})).toEqual({blocked:false,blockReason:null,candidates:[]});
 });
 it('blocks a seller and lets her ask the admin, without naming other people',()=>{
  const result=editDuplicateBlock({candidates:[candidate({ownerName:'Lucía'})],accountId:'5',admin:false});
  expect(result.blocked).toBe(true);
  expect(result.blockReason).toBe('No podés guardarlo: “Hotel Sol” (H12, Colón) tiene el mismo teléfono. Revisá el dato; si es el mismo negocio, avisale al admin.');
  expect(result.blockReason).not.toContain('Lucía');
 });
 it('tells an admin she can save anyway, strongest reason first',()=>{
  const result=editDuplicateBlock({candidates:[candidate({id:'20',code:'H20',name:'Posada',reason:'email'}),candidate({})],accountId:'5',admin:true});
  expect(result.blockReason).toBe('“Hotel Sol” (H12, Colón) tiene el mismo teléfono. Revisá el dato o guardalo igual si son negocios distintos.');
  expect(result.candidates.map(c=>c.id)).toEqual(['12','20']);
 });
});
