import {describe,expect,it} from 'vitest';
import {DHASH_COLUMNS,DHASH_ROWS,dhashFromImage,dhashFromLuminance,hammingDistance,luminanceGridFromImage,luminanceOf} from './dhash';

const grid=(f:(x:number,y:number)=>number)=>Array.from({length:DHASH_ROWS},(_,y)=>Array.from({length:DHASH_COLUMNS},(_,x)=>f(x,y)));
/** Deterministic PRNG so the noise fixtures are stable. */
const prng=(seed:number)=>()=>{seed=(seed*1664525+1013904223)>>>0;return seed/2**32;};
const photo=(x:number,y:number)=>128+60*Math.sin(x*0.9+y*0.5)+40*Math.cos(y*1.3-x*0.4);
const hashOf=(f:(x:number,y:number)=>number)=>dhashFromLuminance({luminance:grid(f)}).hash;

describe('dhashFromLuminance',()=>{
 it('packs known matrices into known hashes',()=>{
  // Arrange / Act / Assert
  expect(hashOf(x=>100-x)).toBe('ffffffffffffffff');
  expect(hashOf(x=>x)).toBe('0000000000000000');
  expect(hashOf(x=>x%2===0?10:0)).toBe('aaaaaaaaaaaaaaaa');
  expect(hashOf((x,y)=>y===0?100-x:x)).toBe('ff00000000000000');
  expect(hashOf((x,y)=>y===7&&x===7?-5:0)).toBe('0000000000000002');
  expect(hashOf((x,y)=>y===7&&x===8?-5:0)).toBe('0000000000000001');
 });
 it('treats equal neighbours as 0 (only a strictly brighter left pixel is 1)',()=>{
  expect(hashOf(()=>42)).toBe('0000000000000000');
 });
 it('rejects a grid that is not 8 rows of 9 finite values',()=>{
  expect(()=>dhashFromLuminance({luminance:grid(()=>1).slice(1)})).toThrow();
  expect(()=>dhashFromLuminance({luminance:grid(()=>1).map(r=>r.slice(1))})).toThrow();
  expect(()=>dhashFromLuminance({luminance:grid((x,y)=>x===3&&y===3?Number.NaN:1)})).toThrow();
 });
 it('keeps recompression noise and a uniform brightness or contrast change within 10 bits',()=>{
  const original=hashOf(photo);
  for(const seed of [1,2,3,4,5]){const rand=prng(seed);expect(hammingDistance({a:original,b:hashOf((x,y)=>photo(x,y)+(rand()-0.5)*6)})).toBeLessThanOrEqual(10);}
  expect(hammingDistance({a:original,b:hashOf((x,y)=>photo(x,y)+25)})).toBe(0);
  expect(hammingDistance({a:original,b:hashOf((x,y)=>photo(x,y)*0.8+10)})).toBe(0);
 });
 it('gives more than 20 bits for a different picture',()=>{
  const different=(x:number,y:number)=>128+70*Math.cos(x*1.7-y*0.3)-50*Math.sin(y*2.1+x*0.2);
  expect(hammingDistance({a:hashOf(photo),b:hashOf(different)})).toBeGreaterThan(20);
 });
});

describe('hammingDistance',()=>{
 it('covers the extremes',()=>{
  expect(hammingDistance({a:'0000000000000000',b:'0000000000000000'})).toBe(0);
  expect(hammingDistance({a:'0000000000000000',b:'ffffffffffffffff'})).toBe(64);
  expect(hammingDistance({a:'aaaaaaaaaaaaaaaa',b:'5555555555555555'})).toBe(64);
  expect(hammingDistance({a:'0000000000000001',b:'0000000000000000'})).toBe(1);
  expect(hammingDistance({a:'8000000000000000',b:'0000000000000001'})).toBe(2);
 });
 it('is symmetric',()=>{
  expect(hammingDistance({a:'0123456789abcdef',b:'fedcba9876543210'})).toBe(hammingDistance({a:'fedcba9876543210',b:'0123456789abcdef'}));
 });
 it.each([['',''],['ABCDEFABCDEFABCD','0000000000000000'],['000000000000000','0000000000000000'],['00000000000000000','0000000000000000'],['000000000000000g','0000000000000000']])('rejects %j vs %j',(a,b)=>{
  expect(()=>hammingDistance({a,b})).toThrow();
 });
});

describe('canvas helpers',()=>{
 it('uses the BT.601 luma weights',()=>{
  expect(luminanceOf({r:255,g:255,b:255})).toBeCloseTo(255);
  expect(luminanceOf({r:100,g:0,b:0})).toBeCloseTo(29.9);
 });
 it('returns null instead of guessing when the canvas cannot be read (jsdom has no 2d context)',()=>{
  const image=document.createElement('img');
  expect(luminanceGridFromImage({image})).toBeNull();
  expect(dhashFromImage({image})).toBeNull();
 });
});
