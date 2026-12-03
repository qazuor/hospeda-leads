import {afterEach,describe,expect,it} from 'vitest';
import {LIST_RETURN_KEY,isListReturnState,listReturnPath,readListReturn,saveListReturn} from './listReturn';

describe('list return (smoke 3 M3)',()=>{
 afterEach(()=>window.sessionStorage.clear());
 it('goes back to the plain list when nothing was remembered',()=>{
  expect(readListReturn()).toBeNull();
  expect(listReturnPath()).toBe('/accounts');
 });
 it('keeps the basic list filters and scroll',()=>{
  saveListReturn({search:'?chip=clients&q=sol',scrollY:812.4});
  expect(readListReturn()).toEqual({search:'?chip=clients&q=sol',scrollY:812});
  expect(listReturnPath()).toBe('/accounts?chip=clients&q=sol');
 });
 it('ignores a stored value that is not a query string',()=>{
  window.sessionStorage.setItem(LIST_RETURN_KEY,JSON.stringify({search:'//evil.example',scrollY:10}));
  expect(listReturnPath()).toBe('/accounts');
 });
 it('recognizes the router state of the «volver» links',()=>{
  expect(isListReturnState({listReturn:true})).toBe(true);
  expect(isListReturnState(null)).toBe(false);
  expect(isListReturnState({listReturn:'yes'})).toBe(false);
 });
});
