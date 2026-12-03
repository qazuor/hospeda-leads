import {describe,expect,it} from 'vitest';
import {matchContactPosition} from './contactPosition';

const positions=['Propietario/a','Socio/a','Gerente','Administrador/a','Encargado/a','Recepción','Ventas / comercial','Marketing','Otro'];
describe('matchContactPosition (smoke N3)',()=>{
 it('maps legacy free text to the catalog role',()=>{
  expect(matchContactPosition({value:'Dueña',positions})).toBe('Propietario/a');
  expect(matchContactPosition({value:'dueño',positions})).toBe('Propietario/a');
  expect(matchContactPosition({value:'propietaria',positions})).toBe('Propietario/a');
  expect(matchContactPosition({value:'Encargada',positions})).toBe('Encargado/a');
  expect(matchContactPosition({value:'recepcionista',positions})).toBe('Recepción');
 });
 it('leaves catalog values, empty and unknown text alone',()=>{
  expect(matchContactPosition({value:'Propietario/a',positions})).toBeNull();
  expect(matchContactPosition({value:'',positions})).toBeNull();
  expect(matchContactPosition({value:'Duenio',positions})).toBeNull();
  expect(matchContactPosition({value:'Chef',positions})).toBeNull();
 });
});
