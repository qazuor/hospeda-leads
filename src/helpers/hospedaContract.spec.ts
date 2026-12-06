// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {ZodError} from 'zod';
import {hospedaEnvelopeSchema,hospedaEventDataSchemas,hospedaFeedSchema,isPseudonymisedData,parseHospedaEventData,pseudonymiseEventData} from './hospedaContract';
import {envelope,planRef,sampleData} from '../../scripts/lib/hospedaFixtures';

describe('Hospeda event envelope',()=>{
 it('parses a valid envelope and ignores unknown fields',()=>{
  const parsed=hospedaEnvelopeSchema.parse({...envelope({type:'payment.credited'}),extra:'ignored'});
  expect(parsed.type).toBe('payment.credited');
  expect(parsed.subject).toEqual({userId:'user-1',vertical:'accommodation'});
  expect('extra' in parsed).toBe(false);
 });
 it('reads missing optional fields as null/false and keeps unknown verticals for the processor to reject',()=>{
  const {emittedAt:_e,naturalKey:_n,historical:_h,...rest}=envelope({type:'user.created'});
  const parsed=hospedaEnvelopeSchema.parse({...rest,subject:{userId:null,vertical:'galaxy'}});
  expect([parsed.emittedAt,parsed.naturalKey,parsed.historical,parsed.subject.userId,parsed.subject.vertical]).toEqual([null,null,false,null,'galaxy']);
 });
 it('rejects an envelope without id, with a bad date or a negative seq',()=>{
  const base=envelope({type:'user.created'});
  for(const bad of [{...base,id:'not-a-uuid'},{...base,occurredAt:'yesterday'},{...base,seq:-1},{...base,type:''},{...base,version:0},{...base,subject:undefined}])
   expect(hospedaEnvelopeSchema.safeParse(bad).success).toBe(false);
 });
 it('parses a feed page',()=>{
  expect(hospedaFeedSchema.parse({events:[envelope({type:'user.created'})],nextAfter:18452,hasMore:true}).hasMore).toBe(true);
  expect(hospedaFeedSchema.safeParse({events:[],hasMore:false}).success).toBe(false);
 });
});

describe('Hospeda v1 event data',()=>{
 for(const type of Object.keys(hospedaEventDataSchemas)){
  it(`accepts a valid ${type}`,()=>{
   const result=parseHospedaEventData({type,version:1,data:sampleData[type]});
   expect(result.known).toBe(true);
   if(result.known)expect(result.event.type).toBe(type);
  });
 }
 it('has a sample for every known type',()=>{
  expect(Object.keys(sampleData).sort()).toEqual(Object.keys(hospedaEventDataSchemas).sort());
 });
 it('rejects invalid data of a known type with a ZodError',()=>{
  const invalid:Record<string,Record<string,unknown>>={
   'user.created':{...sampleData['user.created'],createdAt:'nope'},
   'listing.status_changed':{...sampleData['listing.status_changed'],status:'GONE'},
   'trial.ended':{...sampleData['trial.ended'],outcome:'cancelled'},
   'subscription.created':{...sampleData['subscription.created'],class:'LAPIDA'},
   'payment.credited':{...sampleData['payment.credited'],sequence:0},
   'payment.refunded':{...sampleData['payment.refunded'],amountMinor:-5},
   'payment.released':{...sampleData['payment.released'],reason:'lost'},
   'account.closed':{},
  };
  for(const [type,data] of Object.entries(invalid))expect(()=>parseHospedaEventData({type,version:1,data}),type).toThrow(ZodError);
 });
 it('parses payment.chargeback_reversed (P15), with or without a credited period',()=>{
  const valid=parseHospedaEventData({type:'payment.chargeback_reversed',version:1,data:sampleData['payment.chargeback_reversed']});
  expect(valid.known&&valid.event.type==='payment.chargeback_reversed'&&[valid.event.data.creditId,valid.event.data.markId,valid.event.data.amountMinor,valid.event.data.manualPaymentId]).toEqual(['credit-1','mark-1',1500000,null]);
  const {creditId:_c,...withoutKey}=sampleData['payment.chargeback_reversed']!;
  for(const data of [{...sampleData['payment.chargeback_reversed'],creditId:null},withoutKey]){
   const parsed=parseHospedaEventData({type:'payment.chargeback_reversed',version:1,data});
   expect(parsed.known&&parsed.event.type==='payment.chargeback_reversed'&&parsed.event.data.creditId).toBeNull();
  }
  for(const bad of [{amountMinor:0},{markId:''},{reversedAt:'yesterday'},{sequence:0}])
   expect(()=>parseHospedaEventData({type:'payment.chargeback_reversed',version:1,data:{...sampleData['payment.chargeback_reversed'],...bad}}),JSON.stringify(bad)).toThrow(ZodError);
 });
 it('keeps plan_changed direction open: cycle_change and unknown values parse',()=>{
  for(const direction of ['upgrade','downgrade','cycle_change','something_new']){
   const parsed=parseHospedaEventData({type:'subscription.plan_changed',version:1,data:{...sampleData['subscription.plan_changed'],direction}});
   expect(parsed.known&&parsed.event.type==='subscription.plan_changed'&&parsed.event.data.direction).toBe(direction);
  }
  expect(()=>parseHospedaEventData({type:'subscription.plan_changed',version:1,data:{...sampleData['subscription.plan_changed'],direction:''}})).toThrow(ZodError);
 });
 it('accepts refunds and reversals of payments without a credited period (null subscription, chain and sequence)',()=>{
  for(const type of ['payment.refunded','payment.chargeback_reversed'] as const){
   const parsed=parseHospedaEventData({type,version:1,data:{...sampleData[type],creditId:null,subscriptionId:null,chainId:null,sequence:null}});
   expect(parsed.known&&parsed.event.type===type&&[parsed.event.data.creditId,parsed.event.data.subscriptionId,parsed.event.data.chainId,parsed.event.data.sequence]).toEqual([null,null,null,null]);
  }
 });
 it('tolerates unknown types and versions (stored, no effect)',()=>{
  expect(parseHospedaEventData({type:'invoice.issued',version:1,data:{}})).toEqual({known:false});
  expect(parseHospedaEventData({type:'payment.credited',version:2,data:{whatever:true}})).toEqual({known:false});
 });
 it('keeps billingCycle open and reads nullable keys that are missing as null',()=>{
  const data={...sampleData['payment.credited'],plan:planRef({billingCycle:'bimonthly',cycleMonths:2})};
  delete (data as Record<string,unknown>).manualPaymentId;
  const result=parseHospedaEventData({type:'payment.credited',version:1,data});
  expect(result.known&&result.event.type==='payment.credited'&&[result.event.data.plan?.billingCycle,result.event.data.plan?.cycleMonths,result.event.data.manualPaymentId]).toEqual(['bimonthly',2,null]);
 });
});

describe('pseudonymiseEventData (account.closed)',()=>{
 it('keeps only ids, dates and statuses of personal v1 events, which still parse',()=>{
  const user=pseudonymiseEventData({type:'user.created',version:1,data:sampleData['user.created']!});
  expect(user).toEqual({pseudonymised:true,userId:'user-1',createdAt:'2026-12-01T10:00:00.000Z'});
  expect(parseHospedaEventData({type:'user.created',version:1,data:user}).known).toBe(true);
  const listing=pseudonymiseEventData({type:'listing.status_changed',version:1,data:sampleData['listing.status_changed']!});
  expect(listing).toEqual({pseudonymised:true,listingId:'listing-1',vertical:'accommodation',ownerUserId:'user-1',status:'PUBLISHED',previousStatus:'DRAFT'});
  const parsed=parseHospedaEventData({type:'listing.status_changed',version:1,data:listing});
  expect(parsed.known&&parsed.event.type==='listing.status_changed'&&[parsed.event.data.name,parsed.event.data.email,parsed.event.data.status]).toEqual([null,null,'PUBLISHED']);
  expect(isPseudonymisedData(listing)).toBe(true);
  expect(isPseudonymisedData(sampleData['listing.created'])).toBe(false);
 });
 it('blanks a personal event of unknown version entirely and removes free-text fields of other types',()=>{
  expect(pseudonymiseEventData({type:'user.updated',version:2,data:{userId:'u',email:'x@example.com'}})).toEqual({pseudonymised:true});
  const changed=pseudonymiseEventData({type:'subscription.status_changed',version:1,data:sampleData['subscription.status_changed']!});
  expect('cancellationReason' in changed).toBe(false);
  expect(changed.to).toBe('CANCELLED');
  expect(parseHospedaEventData({type:'subscription.status_changed',version:1,data:changed}).known).toBe(true);
  expect(pseudonymiseEventData({type:'payment.credited',version:1,data:sampleData['payment.credited']!})).toEqual(sampleData['payment.credited']);
 });
});
