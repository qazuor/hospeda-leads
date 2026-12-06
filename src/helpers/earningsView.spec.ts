import {describe,expect,it} from 'vitest';
import {batchText,pesos,rowConcept,rowSubject,yearMonthLabel} from './earningsView';
import type {EarningsRow} from '../endpoints/earnings_mine.schema';

const row=(over:Partial<EarningsRow>={}):EarningsRow=>({concept:'payment1',amount:9000,retroactive:false,account:{id:'7',code:'H7',name:'Cabañas'},vertical:'accommodation',batchMonth:null,chargebackReversed:false,...over});
const nb=(text:string)=>text.replace(/ /g,' ');

describe('earningsView',()=>{
 it('labels months and amounts',()=>{
  expect(yearMonthLabel({month:'2026-12'})).toBe('dic. 2026');
  expect([nb(pesos({amount:9000})),nb(pesos({amount:-3000}))]).toEqual(['$ 9.000','-$ 3.000']);
 });
 it('names the business or the batch of a row',()=>{
  expect(rowSubject({row:row()})).toBe('H7 · Cabañas · Alojamiento');
  expect(rowSubject({row:row({concept:'quantity',account:null,vertical:null,batchMonth:'2027-01'})})).toBe('Tanda de ene. 2027');
 });
 it('marks a negative row that is not a clawback as a correction and a positive clawback as a reversal',()=>{
  expect([rowConcept({row:row()}),rowConcept({row:row({amount:-9000})}),rowConcept({row:row({concept:'clawback',amount:-3000})}),rowConcept({row:row({concept:'clawback',amount:3000})})]).toEqual(['Venta inicial · pago 1','Venta inicial · pago 1 (corrección)','Descuento por devolución','Reintegro de descuento por devolución']);
 });
 it('labels the refund of a discount whose chargeback Hospeda won (P15)',()=>{
  expect(rowConcept({row:row({concept:'clawback',amount:3000,chargebackReversed:true})})).toBe('Reintegro por contracargo revertido');
 });
 it('explains the batch progress',()=>{
  expect(nb(batchText({batch:{batchMonth:'2026-12',payMonth:'2027-02',clients:9,tier:null,nextTier:{clients:10,bonus:50000}}}))).toBe('Tanda de dic. 2026: 9 clientes. Te falta 1 para el tramo de $ 50.000, que se cobra en feb. 2027.');
  expect(nb(batchText({batch:{batchMonth:'2026-12',payMonth:'2027-02',clients:12,tier:{clients:10,bonus:50000},nextTier:{clients:25,bonus:100000}}}))).toBe('Tanda de dic. 2026: 12 clientes. Llegaste al tramo de $ 50.000. Te faltan 13 para el tramo de $ 100.000, que se cobra en feb. 2027.');
  expect(nb(batchText({batch:{batchMonth:'2026-12',payMonth:'2027-02',clients:61,tier:{clients:60,bonus:300000},nextTier:null}}))).toBe('Tanda de dic. 2026: 61 clientes. Llegaste al tramo de $ 300.000. Es el tramo más alto; se cobra en feb. 2027.');
 });
});
