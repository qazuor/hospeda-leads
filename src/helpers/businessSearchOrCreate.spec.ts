// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {readAddBusinessParams,readSearchOrCreate} from './businessSearchOrCreate';

describe('readSearchOrCreate (spec 98 §17)',()=>{
 it('reads the search and a phone prefill',()=>{
  // Arrange
  const params=new URLSearchParams({q:'+5493442453797',createPhone:'+5493442453797'});
  // Act
  const value=readSearchOrCreate(params);
  // Assert
  expect(value).toEqual({query:'+5493442453797',prefill:{telefono:'+5493442453797'}});
 });
 it('reads an Instagram prefill as @username, normalized',()=>{
  expect(readSearchOrCreate(new URLSearchParams({q:'Cabanas_Del_Rio',createInstagram:'https://www.instagram.com/Cabanas_Del_Rio/'}))).toEqual({query:'Cabanas_Del_Rio',prefill:{instagram:'@cabanas_del_rio'}});
 });
 it('keeps the search but drops a prefill that is not a phone or a username',()=>{
  expect(readSearchOrCreate(new URLSearchParams({q:'x',createPhone:'<script>'}))).toEqual({query:'x',prefill:null});
  expect(readSearchOrCreate(new URLSearchParams({q:'x',createInstagram:'not a user!'}))).toEqual({query:'x',prefill:null});
 });
 it('ignores the params without a search',()=>{
  expect(readSearchOrCreate(new URLSearchParams({createPhone:'+5493442453797'}))).toBeNull();
  expect(readSearchOrCreate(new URLSearchParams())).toBeNull();
 });
});

describe('readAddBusinessParams (script «Crear negocio»)',()=>{
 it('searches the phone and prefills the name',()=>{
  expect(readAddBusinessParams(new URLSearchParams({nombre:'Hostería del Río',telefono:'+5493442453797'}))).toEqual({q:'+5493442453797',nombre:'Hostería del Río'});
 });
 it('searches the name when there is no contact',()=>{
  expect(readAddBusinessParams(new URLSearchParams({nombre:'Cabañas Sol'}))).toEqual({q:'Cabañas Sol',nombre:'Cabañas Sol'});
  expect(readAddBusinessParams(new URLSearchParams())).toEqual({q:'',nombre:''});
 });
 it('removes control characters and caps lengths',()=>{
  const value=readAddBusinessParams(new URLSearchParams({nombre:'A\nB\t'+'x'.repeat(400),telefono:'1'.repeat(300)}));
  expect(value.nombre.startsWith('A B x')).toBe(true);expect(value.nombre.length).toBe(300);expect(value.q.length).toBe(120);
 });
});
