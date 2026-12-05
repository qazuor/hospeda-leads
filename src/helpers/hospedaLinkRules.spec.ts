import {describe,expect,it} from 'vitest';
import {HOSPEDA_CAUSES,HOSPEDA_SALE_REJECTED_OTHER,HOSPEDA_SALE_REJECTED_TRIAL,LINK_CANDIDATE_LIMIT,STALE_TRIAL_EXPIRY_DAYS,confirmTarget,hospedaSaleDecision,isStaleTrialExpiry,liveTransition,strongestHospedaChange,rankLinkCandidates,statusFromProjection,trialUntilText,type CandidateFacts,type CandidateHit,type HospedaClientState,type HospedaStatusChange} from './hospedaLinkRules';

const hit=(id:string,score:number,reason:CandidateHit['reason']='name'):CandidateHit=>({id,code:`H${id}`,name:`Negocio ${id}`,city:'Colón',score,reason});
const facts=(entries:Record<string,Partial<CandidateFacts>>)=>new Map(Object.entries(entries).map(([id,f])=>[id,{status:'contacted',rubros:[],...f} as CandidateFacts]));
const client=(values:Partial<HospedaClientState&{trialEndedAt:Date|null;trialEndsAt:Date|null}>={}):HospedaClientState&{trialEndedAt?:Date|null;trialEndsAt?:Date|null}=>({trialStatus:null,firstPaymentAt:null,subscriptionStatus:null,...values});

describe('rankLinkCandidates',()=>{
 it('merges hits per business, keeps the best score and adds a bonus per extra reason',()=>{
  const ranked=rankLinkCandidates({hits:[hit('1',70),hit('1',100,'phone'),hit('1',100,'email'),hit('1',100,'whatsapp'),hit('2',100,'phone')],facts:facts({'1':{},'2':{}}),vertical:'accommodation'});
  expect(ranked.map(c=>[c.accountId,c.score])).toEqual([['1',110],['2',100]]);// +5 per extra reason, capped at +10
  expect(ranked[0]!.reasons).toEqual(['name','phone','email','whatsapp']);
 });
 it('adds the pending-sale and vertical bonuses with their reasons',()=>{
  const ranked=rankLinkCandidates({hits:[hit('1',90),hit('2',80),hit('3',80)],facts:facts({'1':{},'2':{status:'sold_pending'},'3':{rubros:['Alojamiento']}}),vertical:'accommodation'});
  expect(ranked.map(c=>[c.accountId,c.score,c.reasons])).toEqual([['2',95,['name','sold_pending']],['1',90,['name']],['3',90,['name','vertical']]]);
 });
 it('only counts the rubro of the client vertical, and none for verticals without rubro',()=>{
  expect(rankLinkCandidates({hits:[hit('1',80)],facts:facts({'1':{rubros:['Gastronomía']}}),vertical:'accommodation'})[0]!.score).toBe(80);
  expect(rankLinkCandidates({hits:[hit('1',80)],facts:facts({'1':{rubros:['Gastronomía']}}),vertical:'venue'})[0]!.score).toBe(90);
  expect(rankLinkCandidates({hits:[hit('1',80)],facts:facts({'1':{rubros:['Alojamiento']}}),vertical:'partner'})[0]!.score).toBe(80);
 });
 it('keeps at most five, drops businesses without facts and breaks ties by id',()=>{
  const hits=['9','3','7','1','5','2','8'].map(id=>hit(id,60));
  const ranked=rankLinkCandidates({hits,facts:facts(Object.fromEntries(['9','3','7','1','5','2'].map(id=>[id,{}]))),vertical:'accommodation'});
  expect(ranked).toHaveLength(LINK_CANDIDATE_LIMIT);
  expect(ranked.map(c=>c.accountId)).toEqual(['1','2','3','5','7']);
 });
});

describe('statusFromProjection',()=>{
 it('paid → Cliente, even with an active trial',()=>{
  expect(statusFromProjection({client:client({firstPaymentAt:new Date(),trialStatus:'active'})})).toEqual({status:'client',cause:HOSPEDA_CAUSES.confirmPaid,trialEnded:false});
 });
 it('active trial → En prueba',()=>{
  expect(statusFromProjection({client:client({trialStatus:'active',subscriptionStatus:'CANCELLED'})})).toEqual({status:'trial',cause:HOSPEDA_CAUSES.confirmTrial,trialEnded:false});
 });
 it('converted without payment stays En prueba unless the subscription was lost',()=>{
  expect(statusFromProjection({client:client({trialStatus:'converted',subscriptionStatus:'PENDING'})})?.status).toBe('trial');
  for(const lost of ['ABANDONED','CANCELLED','CHARGE_DECLINED'])expect(statusFromProjection({client:client({trialStatus:'converted',subscriptionStatus:lost})})).toEqual({status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true});
 });
 it('expired without payment → Interesado with the task',()=>{
  expect(statusFromProjection({client:client({trialStatus:'expired'})})).toEqual({status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true});
 });
 it('no trial and no payment (or no projection) → unchanged',()=>{
  expect(statusFromProjection({client:client({subscriptionStatus:'ACTIVE'})})).toBeNull();
  expect(statusFromProjection({client:null})).toBeNull();
 });
});

const paid:HospedaStatusChange={status:'client',cause:HOSPEDA_CAUSES.confirmPaid,trialEnded:false};
const inTrial:HospedaStatusChange={status:'trial',cause:HOSPEDA_CAUSES.confirmTrial,trialEnded:false};
const ended:HospedaStatusChange={status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true};

describe('liveTransition',()=>{
 it('first PRINCIPAL payment → Cliente unless already Cliente',()=>{
  expect(liveTransition({signal:{type:'payment.credited',firstPrincipalPayment:true},client:client({firstPaymentAt:new Date()}),accountStatus:'trial'})).toEqual({status:'client',cause:HOSPEDA_CAUSES.firstPayment,trialEnded:false});
  expect(liveTransition({signal:{type:'payment.credited',firstPrincipalPayment:true},client:client(),accountStatus:'interested'})?.status).toBe('client');
  expect(liveTransition({signal:{type:'payment.credited',firstPrincipalPayment:true},client:client(),accountStatus:'client'})).toBeNull();
  expect(liveTransition({signal:{type:'payment.credited',firstPrincipalPayment:false},client:client(),accountStatus:'trial'})).toBeNull();
 });
 it('trial expired without payment → Interesado + task, only from En prueba or «Vendido · por confirmar»',()=>{
  const expired={type:'trial.ended',outcome:'expired'} as const;
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'trial'})).toEqual({status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true});
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'sold_pending'})?.status).toBe('interested');
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired',firstPaymentAt:new Date()}),accountStatus:'trial'})).toBeNull();
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'contacted'})).toBeNull();
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'client'})).toBeNull();
 });
 it('reads the projection: a stale expiry while a newer trial is active does nothing',()=>{
  expect(liveTransition({signal:{type:'trial.ended',outcome:'expired'},client:client({trialStatus:'active'}),accountStatus:'trial'})).toBeNull();
 });
 it('converted without payment stays En prueba',()=>{
  expect(liveTransition({signal:{type:'trial.ended',outcome:'converted'},client:client({trialStatus:'converted'}),accountStatus:'trial'})).toBeNull();
 });
 it('lost PRINCIPAL subscription (in the projection) after conversion without payment → Interesado; during an active trial it waits',()=>{
  const lost=(principal=true)=>({type:'subscription.status_changed',principal}) as const;
  const converted=(subscriptionStatus:string,extra:Partial<HospedaClientState>={})=>client({trialStatus:'converted',subscriptionStatus,...extra});
  expect(liveTransition({signal:lost(),client:converted('CHARGE_DECLINED'),accountStatus:'trial'})?.status).toBe('interested');
  expect(liveTransition({signal:lost(),client:client({trialStatus:'active',subscriptionStatus:'CANCELLED'}),accountStatus:'trial'})).toBeNull();
  expect(liveTransition({signal:lost(false),client:converted('CANCELLED'),accountStatus:'trial'})).toBeNull();
  expect(liveTransition({signal:lost(),client:converted('PAST_DUE'),accountStatus:'trial'})).toBeNull();
  expect(liveTransition({signal:lost(),client:converted('ABANDONED',{firstPaymentAt:new Date()}),accountStatus:'trial'})).toBeNull();
 });
 it('a stale lost-subscription event does nothing when the projection is newer (ACTIVE)',()=>{
  expect(liveTransition({signal:{type:'subscription.status_changed',principal:true},client:client({trialStatus:'converted',subscriptionStatus:'ACTIVE'}),accountStatus:'trial'})).toBeNull();
 });
 it('a live trial start → En prueba from anything but En prueba / Cliente, and not when another link is paid',()=>{
  const started={type:'trial.started'} as const;
  expect(liveTransition({signal:started,client:client({trialStatus:'active'}),accountStatus:'sold_pending'})).toEqual({status:'trial',cause:HOSPEDA_CAUSES.trialStarted,trialEnded:false});
  expect(liveTransition({signal:started,client:client({trialStatus:'active'}),accountStatus:'interested'})?.status).toBe('trial');
  expect(liveTransition({signal:started,client:client({trialStatus:'active'}),accountStatus:'client'})).toBeNull();
  expect(liveTransition({signal:started,client:client({trialStatus:'active'}),accountStatus:'trial'})).toBeNull();
  expect(liveTransition({signal:started,client:client({trialStatus:'expired'}),accountStatus:'interested'})).toBeNull();
  expect(liveTransition({signal:started,client:client({trialStatus:'active'}),accountStatus:'interested',others:paid})).toBeNull();
 });
 it('an expiry never moves the business while another link is paid or in trial',()=>{
  const expired={type:'trial.ended',outcome:'expired'} as const;
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'trial',others:inTrial})).toBeNull();
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'trial',others:paid})).toBeNull();
  expect(liveTransition({signal:expired,client:client({trialStatus:'expired'}),accountStatus:'trial',others:ended})?.status).toBe('interested');
 });
});

describe('multi-link precedence',()=>{
 it('strongestHospedaChange: Cliente > En prueba > Interesado',()=>{
  expect(strongestHospedaChange({changes:[ended,inTrial,null]})).toBe(inTrial);
  expect(strongestHospedaChange({changes:[inTrial,paid,ended]})).toBe(paid);
  expect(strongestHospedaChange({changes:[null,null]})).toBeNull();
 });
 it('confirmTarget: an expired venue trial on a Cliente business changes nothing',()=>{
  expect(confirmTarget({own:ended,others:null,accountStatus:'client'})).toBeNull();
  expect(confirmTarget({own:inTrial,others:null,accountStatus:'client'})).toBeNull();
  expect(confirmTarget({own:paid,others:null,accountStatus:'client'})).toBe(paid);
 });
 it('confirmTarget: another link in trial wins over this expired one (no task)',()=>{
  expect(confirmTarget({own:ended,others:inTrial,accountStatus:'interested'})).toBe(inTrial);
  expect(confirmTarget({own:ended,others:null,accountStatus:'contacted'})).toBe(ended);
 });
});

describe('hospedaSaleDecision',()=>{
 const sale={saleSellerEmail:'Ana@example.com'};
 it('another seller or no seller → reject without retake',()=>{
  expect(hospedaSaleDecision({...sale,attribution:'seller',sellerEmail:'bea@example.com',target:'trial'})).toEqual({action:'reject',reason:HOSPEDA_SALE_REJECTED_OTHER});
  expect(hospedaSaleDecision({...sale,attribution:'none',sellerEmail:null,target:'client'})).toEqual({action:'reject',reason:HOSPEDA_SALE_REJECTED_OTHER});
  expect(hospedaSaleDecision({...sale,attribution:'none',sellerEmail:null,target:null}).action).toBe('reject');
 });
 it('same seller (case-insensitive) → confirm toward En prueba / Cliente',()=>{
  expect(hospedaSaleDecision({...sale,attribution:'seller',sellerEmail:'ana@example.com',target:'trial'})).toEqual({action:'confirm',reason:null});
  expect(hospedaSaleDecision({...sale,attribution:'seller',sellerEmail:'ana@example.com',target:'client'}).action).toBe('confirm');
 });
 it('same seller but the trial ended unpaid → reject; nothing in Hospeda yet → keep waiting',()=>{
  expect(hospedaSaleDecision({...sale,attribution:'seller',sellerEmail:'ana@example.com',target:'interested'})).toEqual({action:'reject',reason:HOSPEDA_SALE_REJECTED_TRIAL});
  expect(hospedaSaleDecision({...sale,attribution:'seller',sellerEmail:'ana@example.com',target:null})).toEqual({action:'keep',reason:null});
 });
});

describe('trialUntilText',()=>{
 it('uses the Argentine calendar day',()=>{
  expect(trialUntilText({endsAt:'2027-01-01T02:00:00.000Z'})).toBe('En prueba hasta el 31/12/2026');
  expect(trialUntilText({endsAt:new Date('2027-01-15T15:00:00.000Z')})).toBe('En prueba hasta el 15/1/2027');
 });
});

describe('isStaleTrialExpiry',()=>{
 const now=new Date('2027-03-02T15:00:00.000Z');// 2/3/2027 12:00 in Argentina
 const endedDaysAgo=(days:number)=>new Date(Date.parse('2027-03-02T15:00:00.000Z')-days*86_400_000);
 it('is stale only MORE than 30 Argentine calendar days after the trial ended unpaid',()=>{
  expect(STALE_TRIAL_EXPIRY_DAYS).toBe(30);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:endedDaysAgo(29)}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:endedDaysAgo(30)}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:endedDaysAgo(31)}),now})).toBe(true);
 });
 it('counts Argentine days, not UTC days',()=>{
  // 31/1 23:30 in Argentina is already 1/2 in UTC: to 3/3 that is 31 Argentine days (stale) but only 30 UTC days.
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:new Date('2027-02-01T02:30:00.000Z')}),now:new Date('2027-03-03T12:00:00.000Z')})).toBe(true);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:new Date('2027-02-01T02:30:00.000Z')}),now:new Date('2027-03-02T12:00:00.000Z')})).toBe(false);
 });
 it('falls back to the planned end and never applies to a paid, active or converted trial',()=>{
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndsAt:endedDaysAgo(40)}),now})).toBe(true);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired',trialEndedAt:endedDaysAgo(40),firstPaymentAt:new Date()}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:client({trialStatus:'active',trialEndsAt:endedDaysAgo(40)}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:client({trialStatus:'converted',subscriptionStatus:'ACTIVE',trialEndedAt:endedDaysAgo(40)}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:client({trialStatus:'expired'}),now})).toBe(false);
  expect(isStaleTrialExpiry({client:null,now})).toBe(false);
 });
});
