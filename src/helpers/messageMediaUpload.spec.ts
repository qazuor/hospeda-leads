import {describe,expect,it} from 'vitest';
import {isJpeg} from './messageMediaUpload';

describe('isJpeg',()=>{
 it('accepts the JPEG signature and rejects anything else',()=>{
  expect(isJpeg({bytes:new Uint8Array([0xff,0xd8,0xff,0xe0,0])})).toBe(true);
  expect(isJpeg({bytes:new Uint8Array([0x89,0x50,0x4e,0x47])})).toBe(false);
  expect(isJpeg({bytes:new Uint8Array([0xff,0xd8])})).toBe(false);
  expect(isJpeg({bytes:new Uint8Array()})).toBe(false);
  expect(isJpeg({bytes:new TextEncoder().encode('<html>')})).toBe(false);
 });
});
