// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {computeEarningsBalance} from './earningsBalance';

describe('seller balance (spec 113 §Liquidación)',()=>{
 it('earned − paid, counting only months up to the current one',()=>{
  const balance=computeEarningsBalance({currentMonth:'2026-12',months:[{month:'2027-01',total:9000},{month:'2026-12',total:9000},{month:'2026-11',total:20000}],payouts:[{amount:15000,voided:false}]});
  expect(balance).toEqual({earned:29000,paid:15000,balance:14000});
 });
 it('ignores voided payouts and keeps negative months (corrections)',()=>{
  const balance=computeEarningsBalance({currentMonth:'2026-12',months:[{month:'2026-12',total:-3000},{month:'2026-10',total:10000}],payouts:[{amount:5000,voided:true},{amount:2000,voided:false}]});
  expect(balance).toEqual({earned:7000,paid:2000,balance:5000});
 });
 it('can go negative when the seller was paid ahead',()=>{
  expect(computeEarningsBalance({currentMonth:'2026-12',months:[],payouts:[{amount:1000,voided:false}]})).toEqual({earned:0,paid:1000,balance:-1000});
 });
});
