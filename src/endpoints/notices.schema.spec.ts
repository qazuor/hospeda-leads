import {describe,expect,it} from 'vitest';
import {mutationSchema} from './notices.schema';

describe('notices mutation schema: channel_preferences (spec 115)',()=>{
 it('accepts the ten kinds for push and the email keys for email',()=>{
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'push',preferences:{tasks_today:false,sale_decided:true}}).success).toBe(true);
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'email',preferences:{daily_summary:false,payout_recorded:true}}).success).toBe(true);
 });
 it('rejects daily_summary in push and daily kinds in email',()=>{
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'push',preferences:{daily_summary:false}}).success).toBe(false);
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'email',preferences:{tasks_today:false}}).success).toBe(false);
 });
 it('rejects unknown kinds, unknown channels, non-boolean values and extra fields',()=>{
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'push',preferences:{stage_changed:true}}).success).toBe(false);
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'crm',preferences:{sale_decided:true}}).success).toBe(false);
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'email',preferences:{sale_decided:'yes'}}).success).toBe(false);
  expect(mutationSchema.safeParse({action:'channel_preferences',channel:'email',preferences:{},extra:1}).success).toBe(false);
 });
 it('keeps the existing actions working',()=>{
  expect(mutationSchema.safeParse({action:'read',ids:['1']}).success).toBe(true);
  expect(mutationSchema.safeParse({action:'preferences',preferences:{sale_decided:false}}).success).toBe(true);
  expect(mutationSchema.safeParse({action:'preferences',preferences:{daily_summary:false}}).success).toBe(false);
 });
});
