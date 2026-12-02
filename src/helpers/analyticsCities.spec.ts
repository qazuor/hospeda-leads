import {describe,expect,it} from 'vitest';
import {analyticsCityOptions} from './analyticsCities';
import {chartDay} from './crmDates';

describe('analyticsCityOptions (smoke N18)',()=>{
 it('adds the cities the chart shows and the selected one',()=>{
  expect(analyticsCityOptions({catalog:['Colón','Concordia'],chart:['Villa Elisa','Colón',' '],selected:''})).toEqual(['Colón','Concordia','Villa Elisa']);
  expect(analyticsCityOptions({catalog:['Colón'],chart:[],selected:'Ubajay'})).toEqual(['Colón','Ubajay']);
 });
 it('formats chart days as dd/mm without moving them',()=>{
  expect(chartDay('2026-12-01')).toBe('01/12');
  expect(chartDay('Semana 3')).toBe('Semana 3');
 });
});
