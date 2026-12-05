import {randomUUID} from 'node:crypto';

/**
 * Test-only synthetic Hospeda events (contract v1, docs/crm-roadmap/113-contrato-hospeda.md), shared by the unit contract tests and
 * scripts/test-hospeda-integration.ts. Replace with the real examples Hospeda delivers once they exist. No real person or business.
 */

/** A PlanRef of the contract. */
export const planRef=(overrides:Record<string,unknown>={})=>({planId:'plan-basic',planSlug:'basic',planName:'Básico',planVersionId:'pv-basic-1',vertical:'accommodation',
 billingCycle:'monthly',cycleMonths:1,listAmountMinor:1500000,monthlyListAmountMinor:1500000,currency:'ARS',...overrides});

/** Example `data` of every v1 event type. */
export const sampleData:Readonly<Record<string,Record<string,unknown>>>={
 'user.created':{userId:'user-1',email:'owner@example.com',displayName:'Dueña Ejemplo',firstName:'Dueña',lastName:'Ejemplo',
  phones:{mobile:'+54 9 3442 000000',whatsapp:null,work:null,home:null},city:'Colón',region:'Entre Ríos',createdAt:'2026-12-01T10:00:00.000Z'},
 'user.updated':{userId:'user-1',email:'owner2@example.com',displayName:'Dueña Ejemplo',firstName:null,lastName:null,phones:{mobile:null,whatsapp:'3442000001',work:null,home:null},
  city:null,region:null,createdAt:'2026-12-01T10:00:00.000Z'},
 'listing.created':{listingId:'listing-1',vertical:'accommodation',ownerUserId:'user-1',name:'Cabañas Ejemplo',slug:'cabanas-ejemplo',publicUrl:'https://example.com/cabanas-ejemplo',
  city:'Colón',destinationName:'Colón',email:'cabanas@example.com',phone:'3442000002',whatsapp:null,status:'DRAFT',previousStatus:null},
 'listing.updated':{listingId:'listing-1',vertical:'accommodation',ownerUserId:'user-1',name:'Cabañas Ejemplo II',slug:'cabanas-ejemplo',publicUrl:null,
  city:'Colón',destinationName:null,email:null,phone:null,whatsapp:null,status:'DRAFT',previousStatus:null},
 'listing.status_changed':{listingId:'listing-1',vertical:'accommodation',ownerUserId:'user-1',name:'Cabañas Ejemplo',slug:'cabanas-ejemplo',publicUrl:null,
  city:'Colón',destinationName:null,email:null,phone:null,whatsapp:null,status:'PUBLISHED',previousStatus:'DRAFT'},
 'trial.started':{trialId:'trial-1',startedAt:'2026-12-01T10:00:00.000Z',endsAt:'2026-12-31T10:00:00.000Z'},
 'trial.extended':{trialId:'trial-1',endsAt:'2027-01-15T10:00:00.000Z',previousEndsAt:'2026-12-31T10:00:00.000Z'},
 'trial.ended':{trialId:'trial-1',outcome:'expired',endedAt:'2027-01-15T10:00:00.000Z'},
 'subscription.created':{subscriptionId:'sub-1',class:'PRINCIPAL',chainId:'sub-1',succeedsSubscriptionId:null,plan:planRef(),addon:null,paymentMethod:'CARD',status:'ACTIVE'},
 'subscription.status_changed':{subscriptionId:'sub-1',chainId:'sub-1',from:'ACTIVE',to:'CANCELLED',cancellationReason:'user_request',serviceEndsAt:'2027-02-01T00:00:00.000Z'},
 'subscription.plan_changed':{chainId:'sub-1',direction:'upgrade',fromSubscriptionId:'sub-1',toSubscriptionId:'sub-2',from:planRef(),
  to:planRef({planId:'plan-pro',planSlug:'professional',planName:'Profesional',planVersionId:'pv-pro-1',listAmountMinor:2500000,monthlyListAmountMinor:2500000}),effectiveAt:'2027-01-10T00:00:00.000Z'},
 'payment.credited':{creditId:'credit-1',paymentId:'pay-1',manualPaymentId:null,source:'card',subscriptionId:'sub-1',chainId:'sub-1',subscriptionClass:'PRINCIPAL',sequence:1,kind:'period',
  periodStart:'2027-01-01T00:00:00.000Z',periodEnd:'2027-02-01T00:00:00.000Z',creditedAt:'2027-01-01T12:00:00.000Z',plan:planRef(),addonInstanceId:null,chargedAmountMinor:1500000,currency:'ARS'},
 'payment.released':{creditId:'credit-1',subscriptionId:'sub-1',chainId:'sub-1',sequence:1,reason:'refund',releasedAt:'2027-01-05T00:00:00.000Z'},
 'payment.refunded':{creditId:'credit-1',paymentId:'pay-1',manualPaymentId:null,refundId:'refund-1',subscriptionId:'sub-1',chainId:'sub-1',sequence:1,kind:'refund',amountMinor:500000,
  partial:true,executedAt:'2027-01-05T00:00:00.000Z',currency:'ARS'},
 'payment.chargeback_reversed':{creditId:'credit-1',markId:'mark-1',paymentId:'pay-1',manualPaymentId:null,subscriptionId:'sub-1',chainId:'sub-1',sequence:1,amountMinor:1500000,
  reversedAt:'2027-02-10T00:00:00.000Z',currency:'ARS'},
 'account.closed':{userId:'user-1'},
 'catalog.changed':{reason:'price_set'},
};

/** Event types whose subject has no vertical. */
const userLevel=new Set(['user.created','user.updated','account.closed']);

/** A full envelope; `seq` defaults to a fresh value so independent tests never collide. */
export function envelope({type,data,seq,occurredAt='2027-01-01T12:00:00.000Z',userId='user-1',vertical,historical=false,version=1,naturalKey}:{type:string;data?:Record<string,unknown>;seq?:number;occurredAt?:string;userId?:string|null;vertical?:string|null;historical?:boolean;version?:number;naturalKey?:string}) {
 const id=randomUUID();
 return {id,seq:seq??nextSeq(),type,version,occurredAt,emittedAt:occurredAt,historical,naturalKey:naturalKey??`${type}:${id}`,
  subject:{userId,vertical:vertical!==undefined?vertical:type==='catalog.changed'||userLevel.has(type)?null:'accommodation'},data:data??sampleData[type]??{}};
}

// Milliseconds × 1000: suites run back to back on one DB, so a per-second base let a busy earlier suite reach seqs a later one reused, and
// storeHospedaEvent silently dropped them as duplicates (flaky test:hospeda-linking). Stays below Number.MAX_SAFE_INTEGER.
let seqCounter=Date.now()*1000;
/** Monotonic seq for synthetic events. */
export const nextSeq=():number=>++seqCounter;

/**
 * Catalog response with the shape of Hospeda's production plan catalog (hospeda2 migration 0144_production_plan_catalog.sql): slugs are
 * per vertical (`owner-basico`, `venue-pro`…), ranks 10/20/30, names include the vertical except accommodation, which uses English names.
 * Trial/floor plans are not sellable and do not appear. 0144 has no prices: the amounts are the CRM reference prices (test only).
 */
export function productionCatalog({prices={accommodation:[18000,35000,65000],venue:[30000,65000,80000],experience:[15000,35000,50000]},addons=[]}:{prices?:Record<'accommodation'|'venue'|'experience',readonly number[]>;addons?:readonly Record<string,unknown>[]}={}) {
 const names={accommodation:['owner',['Basic','Professional','Premium']],venue:['venue',['Comer y salir Básico','Comer y salir Profesional','Comer y salir Premium']],experience:['experience',['Experiencias Básico','Experiencias Profesional','Experiencias Premium']]} as const;
 const suffixes=['basico','pro','premium'] as const;
 const plansOf=(vertical:keyof typeof names)=>suffixes.map((suffix,index)=>{
  const monthly=prices[vertical][index]!,slug=`${names[vertical][0]}-${suffix}`;
  return {planId:`plan-${slug}`,planSlug:slug,planName:names[vertical][1][index],planVersionId:`pv-${slug}`,rank:(index+1)*10,
   options:[{billingOptionId:`bo-${slug}-m`,billingCycle:'monthly',cycleMonths:1,amountMinor:monthly*100,currency:'ARS'},{billingOptionId:`bo-${slug}-a`,billingCycle:'annual',cycleMonths:12,amountMinor:monthly*1000,currency:'ARS'}]};
 });
 return {generatedAt:'2026-12-01T12:00:00.000Z',verticals:[
  {vertical:'accommodation',trialDays:30,plans:plansOf('accommodation')},{vertical:'venue',trialDays:30,plans:plansOf('venue')},{vertical:'experience',trialDays:30,plans:plansOf('experience')},
  {vertical:'tourist',trialDays:30,plans:[{planId:'plan-tourist-vip',planSlug:'tourist-vip',planName:'VIP',planVersionId:'pv-tourist-vip',rank:10,options:[{billingOptionId:'bo-vip',billingCycle:'monthly',cycleMonths:1,amountMinor:500000,currency:'ARS'}]}]},
  {vertical:'partner',trialDays:0,plans:[{planId:'plan-partner-silver',planSlug:'partner-silver',planName:'Partner Silver',planVersionId:'pv-partner-silver',rank:10,options:[{billingOptionId:'bo-ps',billingCycle:'monthly',cycleMonths:1,amountMinor:9900000,currency:'ARS'}]}]},
 ],addons:[...addons]};
}
