import {describe,expect,it} from 'vitest';
import {sentence} from './businessWorkflow';

describe('sentence (spec 111 smoke N5)',()=>{
 it('ends a typed reason in exactly one period',()=>{
  expect(sentence({text:'No pagó todavía.'})).toBe('No pagó todavía.');
  expect(sentence({text:' No pagó todavía.. '})).toBe('No pagó todavía.');
  expect(sentence({text:'Falta el comprobante'})).toBe('Falta el comprobante.');
 });
});
