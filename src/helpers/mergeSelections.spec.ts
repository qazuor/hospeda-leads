import {describe,expect,it} from 'vitest';
import {defaultMergeSelections} from './mergeSelections';

describe('defaultMergeSelections (spec 111 smoke N10)',()=>{
 it('keeps the source value where the destination is empty, the destination otherwise',()=>{
  expect(defaultMergeSelections({fields:['telefono','email','ciudad','web'],source:{telefono:'3447 1',email:'a@b.c',ciudad:'',web:null},destination:{telefono:'',email:'x@y.z',ciudad:'Colón',web:null}}))
   .toEqual({telefono:'source',email:'destination',ciudad:'destination',web:'destination'});
 });
});

describe('mergeSelectionsWithDefaults (B-6)',()=>{
 it('keeps the target for a field a stale client does not send, and respects an explicit choice',async()=>{
  const {mergeSelectionsWithDefaults}=await import('./mergeSelections');
  expect(mergeSelectionsWithDefaults({selections:{nombre:'source'}})).toEqual({perfilMercadoLibre:'destination',nombre:'source'});
  expect(mergeSelectionsWithDefaults({selections:{perfilMercadoLibre:'source'}})).toEqual({perfilMercadoLibre:'source'});
 });
});
