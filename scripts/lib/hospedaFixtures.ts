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

let seqCounter=Math.floor(Date.now()/1000)*1000;
/** Monotonic seq for synthetic events. */
export const nextSeq=():number=>++seqCounter;
