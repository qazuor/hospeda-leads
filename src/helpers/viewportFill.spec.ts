import {describe,expect,it} from 'vitest';
import {VIEWPORT_FILL_MIN_HEIGHT,viewportFillHeight} from './viewportFill';

describe('viewportFillHeight (smoke 2, advanced table)',()=>{
 it('ends the element at the viewport bottom, leaving room for what follows it',()=>{
  expect(viewportFillHeight({viewportHeight:900,top:420,after:40})).toBe(440);
 });
 it('never goes below the minimum on short windows',()=>{
  expect(viewportFillHeight({viewportHeight:600,top:420,after:40})).toBe(VIEWPORT_FILL_MIN_HEIGHT);
 });
 it('ignores a negative trailing space and rounds down to whole pixels',()=>{
  expect(viewportFillHeight({viewportHeight:900.6,top:100,after:-12})).toBe(800);
 });
});
