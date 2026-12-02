import {describe,expect,it} from 'vitest';
import {isWebLink,joinOtherLinks,splitOtherLinks} from './otherLinks';

describe('otherLinks (spec 111 smoke B1)',()=>{
 it('splits the stored format and joins one per line',()=>{
  expect(splitOtherLinks('https://a.example https://b.example\nhttps://c.example')).toEqual(['https://a.example','https://b.example','https://c.example']);
  expect(joinOtherLinks([' https://a.example ','','https://b.example'])).toBe('https://a.example\nhttps://b.example');
  expect(joinOtherLinks(['  '])).toBeNull();expect(splitOtherLinks(null)).toEqual([]);
 });
 it('accepts only complete web addresses',()=>{
  expect(isWebLink('https://a.example/x')).toBe(true);expect(isWebLink('a.example')).toBe(false);expect(isWebLink('https://localhost')).toBe(false);
 });
});
