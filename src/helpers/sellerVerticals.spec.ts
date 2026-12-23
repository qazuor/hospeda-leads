import {describe,expect,it} from 'vitest';
import {sellerVerticalAllows} from './sellerVerticals';

describe('sellerVerticalAllows',()=>{
 it('a seller without verticals gets everything',()=>{expect(sellerVerticalAllows({sellerVerticals:[],itemVerticals:['Experiencias']})).toBe(true);});
 it('general items reach every seller',()=>{
  for(const itemVerticals of [[],[null],[undefined],['  ']])expect(sellerVerticalAllows({sellerVerticals:['Gastronomía'],itemVerticals})).toBe(true);
 });
 it('only items of an assigned vertical pass, with singular and plural spellings',()=>{
  const sellerVerticals=['Alojamiento','Gastronomía'];
  expect(sellerVerticalAllows({sellerVerticals,itemVerticals:['Alojamientos']})).toBe(true);
  expect(sellerVerticalAllows({sellerVerticals,itemVerticals:['Experiencias','Gastronomía']})).toBe(true);
  expect(sellerVerticalAllows({sellerVerticals,itemVerticals:['Experiencias']})).toBe(false);
 });
});
