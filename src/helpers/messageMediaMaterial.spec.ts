import {describe,expect,it} from 'vitest';
import {mediaMaterialSummary} from './messageMediaMaterial';
import {messageMediaMaterialInput} from '../endpoints/messageMediaMaterial.schema';

const id='0b4fd1c8-0a5e-4f2b-9d1e-7d4b8c6a1f20';
describe('mediaMaterialSummary',()=>{
 it('words the three audit cases',()=>{
  expect(mediaMaterialSummary({before:null,after:'Folleto 2027'})).toBe('Material asociado al mensaje: Folleto 2027');
  expect(mediaMaterialSummary({before:'A',after:'B'})).toBe('Material del mensaje cambiado de A a B');
  expect(mediaMaterialSummary({before:'A',after:null})).toBe('Material quitado del mensaje: A');
 });
});
describe('messageMediaMaterialInput',()=>{
 it('accepts a material, or null to remove it',()=>{
  expect(messageMediaMaterialInput.safeParse({mediaId:id,materialId:id,revision:'2026-12-06 10:00:00+00'}).success).toBe(true);
  expect(messageMediaMaterialInput.safeParse({mediaId:id,materialId:null,revision:'r'}).success).toBe(true);
 });
 it('rejects bad ids, a missing revision and unknown keys',()=>{
  for(const input of [{mediaId:'x',materialId:id,revision:'r'},{mediaId:id,materialId:'x',revision:'r'},{mediaId:id,materialId:id},{mediaId:id,materialId:id,revision:'',},{mediaId:id,materialId:id,revision:'r',extra:1}])expect(messageMediaMaterialInput.safeParse(input).success).toBe(false);
 });
});
