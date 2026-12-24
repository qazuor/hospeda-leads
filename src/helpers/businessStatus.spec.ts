import {describe,expect,it} from 'vitest';
import {allowedOutcomes,businessStatuses,businessStatusLabels,businessStatusPluralLabels,canSellerSetStatus,canSetStatusManually,communicationOutcomes,isBusinessStatus,isExpectedStatus,isSalePreviousStatus,isSellerLockedStatus,manualStatusOptions,nextStatusForOutcome,type BusinessStatus,type CommunicationOutcome} from './businessStatus';

// Transition table of spec 111 (§Tabla de transiciones de estado). '=' keeps the status, null means «no ofrecido».
const table:Record<BusinessStatus,Record<CommunicationOutcome,BusinessStatus|'='|null>>={
 new:{no_answer:'contacted',talked:'in_conversation',interested:'interested',not_interested:'not_interested',sold:'sold_pending'},
 contacted:{no_answer:'=',talked:'in_conversation',interested:'interested',not_interested:'not_interested',sold:'sold_pending'},
 in_conversation:{no_answer:'=',talked:'=',interested:'interested',not_interested:'not_interested',sold:'sold_pending'},
 interested:{no_answer:'=',talked:'=',interested:'=',not_interested:'not_interested',sold:'sold_pending'},
 not_interested:{no_answer:'=',talked:'=',interested:'interested',not_interested:'=',sold:'sold_pending'},
 sold_pending:{no_answer:'=',talked:'=',interested:null,not_interested:null,sold:null},
 trial:{no_answer:'=',talked:'=',interested:null,not_interested:null,sold:null},
 client:{no_answer:'=',talked:'=',interested:null,not_interested:null,sold:null},
};

describe('business status catalog',()=>{
 it('stores the spec 111 statuses, En prueba (spec 113) and En conversación (2026-12-24) with their screen labels',()=>{
  expect(businessStatuses).toEqual(['new','contacted','in_conversation','interested','sold_pending','trial','client','not_interested']);
  expect(businessStatusLabels).toEqual({new:'Nuevo',contacted:'Contactado',in_conversation:'En conversación',interested:'Interesado',sold_pending:'Aceptó',trial:'En prueba',client:'Cliente',not_interested:'No le interesa'});
  expect(businessStatusPluralLabels).toEqual({interested:'Interesados',client:'Clientes',not_interested:'No les interesa'});
 });
 it('rejects the retired statuses',()=>{
  for(const old of ['reviewed','in_management','no_follow_up_scheduled','recontact','archived',null,undefined,3])expect(isBusinessStatus(old)).toBe(false);
  for(const status of businessStatuses)expect(isBusinessStatus(status)).toBe(true);
 });
});

describe('nextStatusForOutcome',()=>{
 for(const status of businessStatuses)for(const outcome of communicationOutcomes){
  const expected=table[status][outcome];
  it(`${status} + ${outcome} → ${expected??'not offered'}`,()=>{
   const result=nextStatusForOutcome({status,outcome});
   if(expected===null){expect(result).toEqual({ok:false,code:'OUTCOME_NOT_ALLOWED'});return;}
   const next=expected==='='?status:expected;
   expect(result).toEqual({ok:true,status:next,changed:next!==status});
  });
 }
 it('never moves a business back along Nuevo → Contactado → En conversación → Interesado automatically',()=>{
  const rank:Partial<Record<BusinessStatus,number>>={new:0,contacted:1,in_conversation:2,interested:3};
  for(const status of ['new','contacted','in_conversation','interested'] as const)for(const outcome of ['no_answer','talked','interested'] as const){
   const result=nextStatusForOutcome({status,outcome});
   if(result.ok)expect(rank[result.status]!).toBeGreaterThanOrEqual(rank[status]!);
  }
 });
 it('offers only No atendió and Hablamos for sold_pending, trial and client',()=>{
  expect(allowedOutcomes({status:'sold_pending'})).toEqual(['no_answer','talked']);
  expect(allowedOutcomes({status:'trial'})).toEqual(['no_answer','talked']);
  expect(allowedOutcomes({status:'client'})).toEqual(['no_answer','talked']);
  expect(allowedOutcomes({status:'interested'})).toEqual(communicationOutcomes);
 });
});

describe('manual status changes',()=>{
 it('lets a seller move between the open statuses and to Aceptó, never to Cliente',()=>{
  expect(manualStatusOptions({role:'user',from:'new'})).toEqual(['contacted','in_conversation','interested','sold_pending','not_interested']);
  expect(manualStatusOptions({role:'user',from:'contacted'})).toEqual(['new','in_conversation','interested','sold_pending','not_interested']);
  expect(manualStatusOptions({role:'user',from:'interested'})).toEqual(['new','contacted','in_conversation','sold_pending','not_interested']);
  expect(manualStatusOptions({role:'user',from:'not_interested'})).toEqual(['new','contacted','in_conversation','interested','sold_pending']);
  for(const from of businessStatuses)expect(canSellerSetStatus({from,to:'client'})).toBe(false);
  for(const from of businessStatuses)expect(canSellerSetStatus({from,to:'trial'})).toBe(false);
 });
 it('locks sold_pending, trial and client for sellers',()=>{
  for(const from of ['sold_pending','trial','client'] as const){
   expect(isSellerLockedStatus({status:from})).toBe(true);
   expect(manualStatusOptions({role:'user',from})).toEqual([]);
  }
  expect(isSellerLockedStatus({status:'interested'})).toBe(false);
 });
 it('lets an admin make any transition, including to Cliente, but not a no-op',()=>{
  expect(manualStatusOptions({role:'admin',from:'sold_pending'})).toEqual(['new','contacted','in_conversation','interested','client','not_interested']);
  expect(canSetStatusManually({role:'admin',from:'new',to:'client'})).toBe(true);
  expect(canSetStatusManually({role:'admin',from:'client',to:'client'})).toBe(false);
  expect(canSetStatusManually({role:'user',from:'new',to:'new'})).toBe(false);
 });
 it('lets only an admin set or remove En prueba by hand (spec 113 §Estado del negocio), never from or to Aceptó',()=>{
  for(const from of businessStatuses)expect(canSetStatusManually({role:'user',from,to:'trial'})).toBe(false);
  for(const from of ['new','contacted','interested','client','not_interested'] as const)expect(canSetStatusManually({role:'admin',from,to:'trial'})).toBe(true);
  expect(canSetStatusManually({role:'admin',from:'sold_pending',to:'trial'})).toBe(false);
  expect(manualStatusOptions({role:'admin',from:'trial'})).toEqual(['new','contacted','in_conversation','interested','client','not_interested']);
  expect(canSetStatusManually({role:'admin',from:'trial',to:'sold_pending'})).toBe(false);
  expect(manualStatusOptions({role:'admin',from:'new'})).toContain('trial');
  expect(manualStatusOptions({role:'user',from:'new'})).not.toContain('trial');
 });
 it('starts a sale only from statuses a rejection can return to',()=>{
  expect(businessStatuses.filter(isSalePreviousStatus)).toEqual(['new','contacted','in_conversation','interested','not_interested']);
 });
});

describe('isExpectedStatus',()=>{
 it('accepts the automatic Nuevo → Contactado of a send confirmed while the form was open, and nothing else',()=>{
  expect(isExpectedStatus({expected:'new',current:'contacted'})).toBe(true);
  expect(isExpectedStatus({expected:'interested',current:'interested'})).toBe(true);
  expect(isExpectedStatus({expected:'contacted',current:'new'})).toBe(false);
  expect(isExpectedStatus({expected:'new',current:'in_conversation'})).toBe(false);
 });
});
