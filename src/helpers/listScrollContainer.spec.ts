import {describe,expect,it} from 'vitest';
import {isHeightLimited,observerRoot,pickAnchor} from './listScrollContainer';

describe('list scroll container (review of ac1001ca)',()=>{
 it('uses the table container as observer root only when it scrolls by itself',()=>{
  const tall={scrollHeight:2000,clientHeight:600},fits={scrollHeight:600,clientHeight:600};
  expect(observerRoot({element:tall,wide:false})).toBe(tall);
  expect(observerRoot({element:fits,wide:true})).toBe(fits);
  expect(observerRoot({element:fits,wide:false})).toBeNull();
  expect(observerRoot({element:null,wide:true})).toBeNull();
  expect(isHeightLimited({element:undefined,wide:true})).toBe(false);
 });
 it('picks the anchor relative to the container top, not the viewport',()=>{
  const rows=[{top:100,bottom:140},{top:140,bottom:180},{top:180,bottom:220}];
  expect(pickAnchor({anchors:rows,rect:r=>r,top:150})).toEqual({anchor:rows[1],offset:-10});
  expect(pickAnchor({anchors:rows,rect:r=>r,top:0})).toEqual({anchor:rows[0],offset:100});
  expect(pickAnchor({anchors:rows,rect:r=>r,top:500})).toBeUndefined();
 });
});
