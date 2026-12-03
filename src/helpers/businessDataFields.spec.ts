import {describe,expect,it} from 'vitest';
import {changedBusinessDataFields} from './businessDataFields';

describe('changedBusinessDataFields (smoke 2)',()=>{
 it('lists only the edited data fields, in label order, for camelCase and snake_case journals',()=>{
  // Arrange
  const before={telefono:'1',perfilInstagram:null,updatedAt:'a',assignedUserEmail:'x@y',sitio_web:'',email:null};
  const after={telefono:'2',perfilInstagram:'hotel',updatedAt:'b',assignedUserEmail:'z@y',sitio_web:null,email:''};
  // Act / Assert
  expect(changedBusinessDataFields({before,after})).toEqual(['telefono','perfilInstagram']);
  expect(changedBusinessDataFields({before:{direccion:'A'},after:{direccion:'A'}})).toEqual([]);
  expect(changedBusinessDataFields({before:null,after:'x'})).toEqual([]);
 });
});
