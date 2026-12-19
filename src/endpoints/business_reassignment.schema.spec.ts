import {describe,expect,it} from 'vitest';
import {postSchema,recipientsSchema} from './business_reassignment.schema';

describe('business reassignment recipients input',()=>{
 it('accepts a non-empty list of emails and keeps it optional on POST',()=>{
  expect(recipientsSchema.parse(['ana@example.com'])).toEqual(['ana@example.com']);
  expect(postSchema.parse({fingerprint:'x'}).recipients).toBeUndefined();
  expect(postSchema.parse({fingerprint:'x',recipients:['ana@example.com']}).recipients).toEqual(['ana@example.com']);
 });
 it('rejects empty, malformed and oversized selections',()=>{
  expect(recipientsSchema.safeParse([]).success).toBe(false);
  expect(recipientsSchema.safeParse(['not-an-email']).success).toBe(false);
  expect(recipientsSchema.safeParse(Array.from({length:201},(_,i)=>`u${i}@example.com`)).success).toBe(false);
 });
});
