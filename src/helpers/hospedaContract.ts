import {z} from 'zod';

/**
 * Spec 113: everything the CRM knows about the Hospeda → CRM event contract v1 (docs/crm-roadmap/113-contrato-hospeda.md) lives in this
 * module, because Hospeda's final payloads may still change slightly. Unknown fields are stripped (ignored); unknown event types or
 * versions parse as `known:false` so the caller stores them and marks them processed without effect. `billingCycle` is an open string:
 * the logic decides only by `cycleMonths`.
 */

/** Verticals of the contract (`subject.vertical` and plan/listing data). */
export const hospedaVerticals=['accommodation','venue','experience','tourist','partner'] as const;
/** A Hospeda vertical. */
export type HospedaVertical=(typeof hospedaVerticals)[number];

/** Opaque Hospeda id (uuid today; not enforced so a format change does not reject events). */
const hid=z.string().trim().min(1).max(200);
const text=z.string().max(2000);
const iso=z.string().datetime({offset:true});
const minor=z.number().int();
const vertical=z.enum(hospedaVerticals);
/** `T|null` in the contract: tolerates a missing key (read as null). */
const opt=<T extends z.ZodTypeAny>(schema:T)=>schema.nullish().transform((value):z.output<T>|null=>value??null);

/** Event envelope (push body and each item of the pull feed). */
export const hospedaEnvelopeSchema=z.object({
 id:z.string().uuid(),
 seq:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
 type:z.string().trim().min(1).max(100),
 version:z.number().int().positive().max(1000),
 occurredAt:iso,
 emittedAt:opt(iso),
 historical:z.boolean().default(false),
 naturalKey:opt(z.string().min(1).max(500)),
 // Stored as received: an unknown vertical must not reject the whole event (the projection rejects it visibly instead).
 subject:z.object({userId:opt(hid),vertical:opt(z.string().trim().min(1).max(40))}),
 data:z.record(z.unknown()).default({}),
});
/** A parsed envelope. */
export type HospedaEnvelope=z.output<typeof hospedaEnvelopeSchema>;

/** Pull feed page: `GET /api/v1/integrations/events?after=&limit=`. Items are parsed one by one with the envelope schema. */
export const hospedaFeedSchema=z.object({events:z.array(z.unknown()),nextAfter:z.number().int().nonnegative(),hasMore:z.boolean()});

/** Plan of a subscription or of a credited period. */
export const planRefSchema=z.object({
 planId:hid,planSlug:z.string().min(1).max(200),planName:z.string().min(1).max(300),planVersionId:hid,vertical,
 billingCycle:z.string().min(1).max(50),cycleMonths:z.number().int().positive().max(120),
 listAmountMinor:minor.nonnegative(),monthlyListAmountMinor:minor.nonnegative(),currency:z.string().min(1).max(10),
});
/** Plan reference (`PlanRef`). */
export type PlanRef=z.output<typeof planRefSchema>;

const userData=z.object({
 // email/name/slug tolerate null: pseudonymised events of a closed account keep only ids, dates and statuses.
 userId:hid,email:opt(z.string().max(320)),displayName:opt(text),firstName:opt(text),lastName:opt(text),
 phones:z.object({mobile:opt(text),whatsapp:opt(text),work:opt(text),home:opt(text)}).default({}),
 city:opt(text),region:opt(text),createdAt:iso,
});
const listingStatus=z.enum(['DRAFT','PUBLISHED','UNPUBLISHED_BY_BILLING','ARCHIVED','MODERATED','PURGED']);
const listingData=z.object({
 listingId:hid,vertical,ownerUserId:hid,name:opt(text),slug:opt(text),publicUrl:opt(text),city:opt(text),destinationName:opt(text),
 email:opt(text),phone:opt(text),whatsapp:opt(text),status:listingStatus,previousStatus:opt(listingStatus),
});
const subscriptionClass=z.enum(['PRINCIPAL','COMPLEMENTO']);
const addonSchema=z.object({addonId:hid,slug:z.string().max(200),name:text,chargeKind:z.enum(['UNA_VEZ','PERIODICO']),cycle:opt(z.string().max(50)),priceMinor:minor.nonnegative()});

/** `data` schema of every v1 event type. */
export const hospedaEventDataSchemas={
 'user.created':userData,
 'user.updated':userData,
 'listing.created':listingData,
 'listing.updated':listingData,
 'listing.status_changed':listingData,
 'trial.started':z.object({trialId:hid,startedAt:iso,endsAt:iso}),
 'trial.extended':z.object({trialId:hid,endsAt:iso,previousEndsAt:opt(iso)}),
 'trial.ended':z.object({trialId:hid,outcome:z.enum(['expired','converted']),endedAt:iso}),
 'subscription.created':z.object({
  subscriptionId:hid,class:subscriptionClass,chainId:hid,succeedsSubscriptionId:opt(hid),plan:opt(planRefSchema),addon:opt(addonSchema),
  paymentMethod:z.enum(['CARD','MANUAL']),status:z.string().min(1).max(50),
 }),
 'subscription.status_changed':z.object({subscriptionId:hid,chainId:hid,from:opt(z.string().max(50)),to:z.string().min(1).max(50),cancellationReason:opt(text),serviceEndsAt:opt(iso)}),
 /** `direction` is an open string like billingCycle: 'upgrade' | 'downgrade' | 'cycle_change' (same plan, new billing cycle) today. Only
  * 'upgrade' opens the «¿Lo provocó el vendedor?» decision, so an unknown future value is stored and never blocks the client. */
 'subscription.plan_changed':z.object({chainId:hid,direction:z.string().trim().min(1).max(50),fromSubscriptionId:hid,toSubscriptionId:hid,from:planRefSchema,to:planRefSchema,effectiveAt:iso}),
 'payment.credited':z.object({
  creditId:hid,paymentId:opt(hid),manualPaymentId:opt(hid),source:z.enum(['card','manual']),subscriptionId:hid,chainId:hid,subscriptionClass,
  sequence:z.number().int().positive(),kind:z.enum(['period','proration']),periodStart:iso,periodEnd:iso,creditedAt:iso,
  plan:opt(planRefSchema),addonInstanceId:opt(hid),chargedAmountMinor:minor.nonnegative(),currency:z.string().min(1).max(10),
 }),
 'payment.released':z.object({creditId:hid,subscriptionId:hid,chainId:hid,sequence:z.number().int().positive(),reason:z.enum(['refund','reimputed','other']),releasedAt:iso}),
 'payment.refunded':z.object({
  creditId:opt(hid),paymentId:opt(hid),manualPaymentId:opt(hid),refundId:opt(hid),
  // Null subscription, chain and sequence: a payment that never had a credited period (one-time add-on, duplicate charge, tombstone, add-on
  // instance). With creditId null too, the CRM stores it and does nothing (no commission involved).
  subscriptionId:opt(hid),chainId:opt(hid),sequence:opt(z.number().int().positive()),
  kind:z.enum(['refund','chargeback']),amountMinor:minor.positive(),partial:z.boolean(),executedAt:iso,currency:z.string().min(1).max(10),
 }),
 // P15: Hospeda won a chargeback (money recovered). `creditId` null = no credited period, so no commission is involved.
 'payment.chargeback_reversed':z.object({
  creditId:opt(hid),markId:hid,paymentId:opt(hid),manualPaymentId:opt(hid),subscriptionId:opt(hid),chainId:opt(hid),sequence:opt(z.number().int().positive()),
  amountMinor:minor.positive(),reversedAt:iso,currency:z.string().min(1).max(10),
 }),
 'account.closed':z.object({userId:hid}),
 'catalog.changed':z.object({reason:z.string().min(1).max(50)}),
} as const;

/** v1 event types the CRM understands. */
export type HospedaEventType=keyof typeof hospedaEventDataSchemas;
/** A known event: its type and parsed `data`. */
export type HospedaEvent={[K in HospedaEventType]:{type:K;data:z.output<(typeof hospedaEventDataSchemas)[K]>}}[HospedaEventType];
/** Version of the contract this module implements. */
export const HOSPEDA_CONTRACT_VERSION=1;

/** Event types whose `data` carries personal data (pseudonymised on `account.closed`, emptied after the retention period). */
export const HOSPEDA_PERSONAL_DATA_TYPES:readonly HospedaEventType[]=['user.created','user.updated','listing.created','listing.updated','listing.status_changed'];

const isKnownType=(type:string):type is HospedaEventType=>Object.hasOwn(hospedaEventDataSchemas,type);

/** v1 fields of a personal-data event kept after pseudonymisation (ids, dates, statuses); everything else is removed. */
const RETAINED_FIELDS:Readonly<Record<string,readonly string[]>>={
 'user.created':['userId','createdAt'],'user.updated':['userId','createdAt'],
 'listing.created':['listingId','vertical','ownerUserId','status','previousStatus'],'listing.updated':['listingId','vertical','ownerUserId','status','previousStatus'],
 'listing.status_changed':['listingId','vertical','ownerUserId','status','previousStatus'],
};
/** Free-text fields of other event types that may carry personal data (removed on `account.closed`, any version). */
const FREE_TEXT_FIELDS:Readonly<Record<string,readonly string[]>>={'subscription.status_changed':['cancellationReason']};

/** True when the stored data was pseudonymised (`account.closed`). */
export const isPseudonymisedData=(data:unknown):boolean=>!!data&&typeof data==='object'&&(data as {pseudonymised?:unknown}).pseudonymised===true;

/**
 * Pseudonymised `data` of an event of a closed account. Personal-data types keep only the v1 ids, dates and statuses (an unknown
 * version keeps nothing, since its shape is unknown) plus `pseudonymised: true`; free-text fields of other types are removed; anything
 * else is returned unchanged. Pure.
 */
export function pseudonymiseEventData({type,version,data}:{type:string;version:number;data:Record<string,unknown>}):Record<string,unknown> {
 if(Object.hasOwn(RETAINED_FIELDS,type)){
  if(version!==HOSPEDA_CONTRACT_VERSION)return {pseudonymised:true};
  return {pseudonymised:true,...Object.fromEntries(RETAINED_FIELDS[type]!.filter(key=>Object.hasOwn(data,key)).map(key=>[key,data[key]]))};
 }
 if(Object.hasOwn(FREE_TEXT_FIELDS,type)){
  const fields=FREE_TEXT_FIELDS[type]!;
  return Object.fromEntries(Object.entries(data).filter(([key])=>!fields.includes(key)));
 }
 return data;
}

/**
 * Parses the `data` of a stored event. Unknown type or version → `{known:false}` (store and skip); a known type with invalid data
 * throws a ZodError (the processor records it and retries).
 */
export function parseHospedaEventData({type,version,data}:{type:string;version:number;data:unknown}):{known:true;event:HospedaEvent}|{known:false} {
 if(version!==HOSPEDA_CONTRACT_VERSION||!isKnownType(type))return {known:false};
 return {known:true,event:{type,data:hospedaEventDataSchemas[type].parse(data)} as HospedaEvent};
}

/**
 * Spec 113 phase 2b: plans and prices catalog, `GET /api/v1/integrations/catalog` (same key header as the feed, `ETag` /
 * `If-None-Match` → 304). Unknown fields are stripped; `billingCycle` and the vertical are open strings (the CRM shows only the verticals
 * it sells and decides by `cycleMonths`). `monthlyListAmountMinor` on a plan is optional: when Hospeda sends it, it is the monthly price.
 */
const catalogOptionSchema=z.object({billingOptionId:hid,billingCycle:z.string().min(1).max(50),cycleMonths:z.number().int().positive().max(120),amountMinor:minor.nonnegative(),currency:z.string().min(1).max(10)});
const catalogPlanSchema=z.object({
 planId:hid,planSlug:z.string().trim().min(1).max(200),planName:z.string().trim().min(1).max(300),planVersionId:hid,rank:z.number().int(),
 monthlyListAmountMinor:minor.nonnegative().nullish(),options:z.array(catalogOptionSchema).max(50),
});
/** The catalog response. */
export const hospedaCatalogSchema=z.object({
 generatedAt:iso,
 verticals:z.array(z.object({vertical:z.string().trim().min(1).max(40),trialDays:opt(z.number().int().nonnegative().max(3650)),plans:z.array(catalogPlanSchema).max(100)})).max(20),
 addons:z.array(z.object({addonId:hid,slug:z.string().trim().min(1).max(200),name:z.string().trim().min(1).max(300),chargeKind:z.enum(['UNA_VEZ','PERIODICO']),cycle:opt(z.string().max(50)),
  priceMinor:minor.nonnegative(),currency:z.string().min(1).max(10),compatibleVerticals:z.array(z.string().max(40)).max(20).default([])})).max(200).default([]),
});
/** A parsed catalog. */
export type HospedaCatalog=z.output<typeof hospedaCatalogSchema>;
/** One plan of the catalog. */
export type HospedaCatalogPlan=HospedaCatalog['verticals'][number]['plans'][number];

/** Hospeda verticals the CRM sells and shows in the simulator and the guide, in display order (spec 113 R1; partner and tourist are not shown). */
export const HOSPEDA_CATALOG_VERTICALS=['accommodation','experience','venue'] as const;

/**
 * Monthly price of a catalog plan in minor units: the monthly option (`cycleMonths = 1`), else the plan's `monthlyListAmountMinor`, else
 * the shortest cycle option divided by its months (rounded half up). Only ARS options count; null for a plan without one (not shown).
 */
export function catalogPlanMonthlyMinor({plan}:{plan:HospedaCatalogPlan}):number|null {
 const options=plan.options.filter(option=>option.currency==='ARS');
 const monthly=options.find(option=>option.cycleMonths===1);
 if(monthly)return monthly.amountMinor;
 if(plan.monthlyListAmountMinor!=null&&options.length)return plan.monthlyListAmountMinor;
 const shortest=[...options].sort((a,b)=>a.cycleMonths-b.cycleMonths)[0];
 return shortest?Math.floor((2*shortest.amountMinor+shortest.cycleMonths)/(2*shortest.cycleMonths)):null;
}
