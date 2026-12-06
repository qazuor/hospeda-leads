import {describe,expect,it} from 'vitest';
import {createInFlightCounter,isJpeg} from './messageMediaUpload';

describe('isJpeg',()=>{
 it('accepts the JPEG signature and rejects anything else',()=>{
  expect(isJpeg({bytes:new Uint8Array([0xff,0xd8,0xff,0xe0,0])})).toBe(true);
  expect(isJpeg({bytes:new Uint8Array([0x89,0x50,0x4e,0x47])})).toBe(false);
  expect(isJpeg({bytes:new Uint8Array([0xff,0xd8])})).toBe(false);
  expect(isJpeg({bytes:new Uint8Array()})).toBe(false);
  expect(isJpeg({bytes:new TextEncoder().encode('<html>')})).toBe(false);
 });
});

describe('createInFlightCounter',()=>{
 it('caps running requests per user and globally, and a release frees its slot once',()=>{
  const counter=createInFlightCounter({perUser:2,global:3});
  const a1=counter.acquire('a'),a2=counter.acquire('a');
  expect(a1).toBeTypeOf('function');expect(a2).toBeTypeOf('function');
  expect(counter.acquire('a')).toBeNull();
  const b1=counter.acquire('b');expect(b1).toBeTypeOf('function');
  expect(counter.acquire('c')).toBeNull();expect(counter.total()).toBe(3);
  a1!();a1!();expect(counter.total()).toBe(2);
  expect(counter.acquire('c')).toBeTypeOf('function');
  a2!();b1!();
 });
 it('forgets a user once all their requests ended',()=>{
  const counter=createInFlightCounter({perUser:1,global:6});
  counter.acquire('a')!();expect(counter.total()).toBe(0);expect(counter.acquire('a')).toBeTypeOf('function');
 });
});
