import {describe,expect,it} from 'vitest';
import {messageMediaFrom} from './messageMediaRead';

const row={id:'a',kind:'image',fileName:null,durationSeconds:null,transcribed:false,hasCopy:false,matchSource:'dhash',revision:'2026-12-06 10:00:00+00',material:{id:'m',title:'Flyer',kind:'deliverable',archived:false,versionId:'v'}};
describe('messageMediaFrom',()=>{
 it('reads a row with its material',()=>{
  expect(messageMediaFrom({value:row})).toEqual(row);
  expect(messageMediaFrom({value:JSON.stringify(row)})).toEqual(row);
 });
 it('reads media without a material',()=>{
  expect(messageMediaFrom({value:{...row,material:null,matchSource:null}})).toMatchObject({material:null,matchSource:null});
 });
 it('is null for no media or malformed values',()=>{
  for(const value of [null,undefined,'x','{',{},{id:'a'},42])expect(messageMediaFrom({value})).toBeNull();
 });
});
