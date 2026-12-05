import type {BusinessStatus} from './businessStatus';
import type {DuplicateReason} from './businessDuplicateMatch';
import {localDay} from './workDates';

/**
 * Spec 113 phase 1b (§Sugerencias de vínculo, §Estado del negocio, §Flujo): the pure rules of linking a Hospeda client (user + vertical)
 * to a CRM business. Candidate ranking, the business status a client's current projection implies, the automatic transition of a live
 * event and what happens to a pending sale. Shared by the processor hook, the decide endpoint and the admin screen.
 */

/** CRM «Rubro» of each Hospeda vertical that has one (partner and tourist have none). */
export const HOSPEDA_VERTICAL_RUBRO:Readonly<Record<string,string>>={accommodation:'Alojamiento',venue:'Gastronomía',experience:'Experiencias'};
/** Screen label of each Hospeda vertical. */
export const hospedaVerticalLabels:Readonly<Record<string,string>>={accommodation:'Alojamiento',venue:'Gastronomía',experience:'Experiencias',partner:'Partner',tourist:'Turista'};
/** Label of a vertical, the raw value when unknown. */
export const hospedaVerticalLabel=({vertical}:{vertical:string}):string=>hospedaVerticalLabels[vertical]??vertical;

/** Why a business is a candidate: a duplicate reason, or a bonus (pending sale, same vertical). */
export type LinkCandidateReason=DuplicateReason|'sold_pending'|'vertical';
/** Screen text of each candidate reason. */
export const linkCandidateReasonLabels:Readonly<Record<LinkCandidateReason,string>>={
 name:'Nombre parecido',phone:'Mismo teléfono',whatsapp:'Mismo WhatsApp',email:'Mismo email',instagram:'Mismo Instagram',sold_pending:'Vendido · por confirmar',vertical:'Mismo rubro',
};
/** A suggested business, as stored in `hospeda_links.candidates` (a snapshot). */
export type LinkCandidate={accountId:string;code:string;name:string;city:string|null;score:number;reasons:LinkCandidateReason[]};
/** Candidates stored per link (spec: up to 5). */
export const LINK_CANDIDATE_LIMIT=5;
/** Bonus of a business in «Vendido · por confirmar»: the seller says she sold it and we wait for Hospeda (I4). */
export const SOLD_PENDING_BONUS=15;
/** Bonus of a business classified in the rubro of the client's vertical. */
export const VERTICAL_BONUS=10;
/** Bonus per extra distinct match (name and phone beat phone alone), at most two. */
export const EXTRA_REASON_BONUS=5;

/** One hit of the similar-business search (several searches may hit the same business). */
export type CandidateHit={id:string;code:string;name:string;city:string|null;score:number;reason:DuplicateReason};
/** What the ranking needs to know about a hit business. */
export type CandidateFacts={status:BusinessStatus;rubros:readonly string[]};

/**
 * Merges the hits per business and ranks them: the best match score, +5 per extra distinct reason (max +10), +15 when the business is
 * «Vendido · por confirmar» and +10 when it has the rubro of the vertical. Highest score first (ties by id), at most 5. Hits without
 * facts (a business that vanished) are dropped. Pure.
 */
export function rankLinkCandidates({hits,facts,vertical}:{hits:readonly CandidateHit[];facts:ReadonlyMap<string,CandidateFacts>;vertical:string}):LinkCandidate[] {
 const merged=new Map<string,{hit:CandidateHit;best:number;reasons:Set<DuplicateReason>}>();
 for(const hit of hits){
  const found=merged.get(hit.id);
  if(found){found.best=Math.max(found.best,hit.score);found.reasons.add(hit.reason);}
  else merged.set(hit.id,{hit,best:hit.score,reasons:new Set([hit.reason])});
 }
 const rubro=HOSPEDA_VERTICAL_RUBRO[vertical];
 const ranked:LinkCandidate[]=[];
 for(const [id,{hit,best,reasons}] of merged){
  const fact=facts.get(id);
  if(!fact)continue;
  const bonusReasons:LinkCandidateReason[]=[...(fact.status==='sold_pending'?['sold_pending' as const]:[]),...(rubro&&fact.rubros.includes(rubro)?['vertical' as const]:[])];
  const score=best+Math.min(reasons.size-1,2)*EXTRA_REASON_BONUS+(fact.status==='sold_pending'?SOLD_PENDING_BONUS:0)+(bonusReasons.includes('vertical')?VERTICAL_BONUS:0);
  ranked.push({accountId:id,code:hit.code,name:hit.name,city:hit.city,score,reasons:[...reasons,...bonusReasons]});
 }
 return ranked.sort((a,b)=>b.score-a.score||Number(a.accountId)-Number(b.accountId)).slice(0,LINK_CANDIDATE_LIMIT);
}

/** Readable causes of the automatic status changes from Hospeda (journal `cause`, shown in Historia). */
export const HOSPEDA_CAUSES={
 confirmTrial:'Vínculo confirmado con Hospeda (en prueba)',
 confirmPaid:'Vínculo confirmado con Hospeda (ya pagó)',
 firstPayment:'Primer pago en Hospeda',
 trialStarted:'Empezó la prueba en Hospeda',
 trialEnded:'Se le terminó la prueba sin pagar',
} as const;
/** Title of the `trial_ended` task (I7). */
export const TRIAL_ENDED_TASK_TITLE='Se le terminó la prueba sin pagar: contactalo';
/** Subscription statuses that end a converted trial without payment (§Flujo, casos borde). */
export const SUBSCRIPTION_LOST_STATUSES:readonly string[]=['ABANDONED','CANCELLED','CHARGE_DECLINED'];

/** The part of `hospeda_clients` the status rules read. */
export type HospedaClientState={trialStatus:'active'|'expired'|'converted'|null;firstPaymentAt:Date|null;subscriptionStatus:string|null};
/** A status Hospeda sets: the target, its readable cause and whether the `trial_ended` task goes with it. */
export type HospedaStatusChange={status:Extract<BusinessStatus,'trial'|'client'|'interested'>;cause:string;trialEnded:boolean};

/**
 * Status of a business when its link is confirmed, from the client's current projection (I5, I7, §Flujo): paid → Cliente; trial active →
 * En prueba; converted without payment → En prueba, unless the subscription was abandoned, cancelled or declined (then as expired);
 * expired without payment → Interesado + task; no trial and no payment → null (unchanged). Pure.
 */
export function statusFromProjection({client}:{client:HospedaClientState|null}):HospedaStatusChange|null {
 if(!client)return null;
 if(client.firstPaymentAt)return {status:'client',cause:HOSPEDA_CAUSES.confirmPaid,trialEnded:false};
 if(client.trialStatus==='active')return {status:'trial',cause:HOSPEDA_CAUSES.confirmTrial,trialEnded:false};
 if(client.trialStatus==='converted'&&!SUBSCRIPTION_LOST_STATUSES.includes(client.subscriptionStatus??''))return {status:'trial',cause:HOSPEDA_CAUSES.confirmTrial,trialEnded:false};
 if(client.trialStatus==='expired'||client.trialStatus==='converted')return {status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true};
 return null;
}

/** Days after the trial ended (Argentine calendar days) beyond which confirming a link no longer moves the business (owner decision). */
export const STALE_TRIAL_EXPIRY_DAYS=30;
/** Journal text of a confirmation whose trial ended long ago. */
export const STALE_TRIAL_EXPIRY_CAUSE=`Prueba vencida hace más de ${STALE_TRIAL_EXPIRY_DAYS} días: sin cambio de estado`;

/** Argentine calendar days from `from` to `to` (both instants). */
const calendarDaysBetween=({from,to}:{from:Date;to:Date}):number=>Math.round((Date.parse(`${localDay(to)}T12:00:00Z`)-Date.parse(`${localDay(from)}T12:00:00Z`))/86_400_000);

/**
 * True when the projection says the trial ended unpaid (the Interesado case of {@link statusFromProjection}) MORE than
 * {@link STALE_TRIAL_EXPIRY_DAYS} Argentine calendar days before `now`, by its end date (`trialEndedAt`, else `trialEndsAt`). On confirm,
 * such a link changes no status and creates no task (a pending sale is still rejected). Live events never use it. Pure.
 */
export function isStaleTrialExpiry({client,now=new Date()}:{client:(HospedaClientState&{trialEndedAt?:Date|null;trialEndsAt?:Date|null})|null;now?:Date}):boolean {
 if(statusFromProjection({client})?.status!=='interested')return false;
 const end=client?.trialEndedAt??client?.trialEndsAt??null;
 return !!end&&calendarDaysBetween({from:new Date(end),to:now})>STALE_TRIAL_EXPIRY_DAYS;
}

/** Precedence of the statuses Hospeda sets when a business has several confirmed links (one per vertical): Cliente > En prueba > Interesado. */
const HOSPEDA_STATUS_RANK:Readonly<Record<HospedaStatusChange['status'],number>>={client:3,trial:2,interested:1};

/** The strongest of several Hospeda statuses (Cliente > En prueba > Interesado), null when none. Ties keep the first. Pure. */
export function strongestHospedaChange({changes}:{changes:readonly (HospedaStatusChange|null)[]}):HospedaStatusChange|null {
 let best:HospedaStatusChange|null=null;
 for(const change of changes)if(change&&(!best||HOSPEDA_STATUS_RANK[change.status]>HOSPEDA_STATUS_RANK[best.status]))best=change;
 return best;
}

/**
 * Status of a business when one of its links is confirmed (or moved to it): the strongest of this link's projection and the business's
 * other confirmed links (a business can have one link per vertical). A Cliente business never goes down. Null: nothing changes. Pure.
 */
export function confirmTarget({own,others,accountStatus}:{own:HospedaStatusChange|null;others:HospedaStatusChange|null;accountStatus:BusinessStatus}):HospedaStatusChange|null {
 const target=strongestHospedaChange({changes:[own,others]});
 if(!target||(accountStatus==='client'&&target.status!=='client'))return null;
 return target;
}

/** A live event, reduced to what the automatic transitions read. Trial and subscription facts come from the projection, never the event. */
export type LiveHospedaSignal=
 |{type:'payment.credited';/** PRINCIPAL period credit that is now the client's first payment. */firstPrincipalPayment:boolean}
 |{type:'trial.started'}
 |{type:'trial.ended';outcome:'expired'|'converted'}
 |{type:'subscription.status_changed';/** The event is about the client's PRINCIPAL chain. */principal:boolean};

/**
 * Automatic transition of a live (non-historical) event on a confirmed link (I6, I7, §Flujo casos borde), reading the occurred_at-ordered
 * projection (`client`) so a stale event recovered by pull never moves a business. `others`: the strongest status of the business's
 * other confirmed links. First PRINCIPAL payment → Cliente. A trial that started (and is still active, unpaid) → En prueba, unless the
 * business is already En prueba or Cliente, or another link is paid. Trial expired without payment, or a converted trial whose PRINCIPAL
 * subscription is now abandoned, cancelled or declined without payment → Interesado + task, only from En prueba or «Vendido · por
 * confirmar» (the sale is rejected) and only when no other link is paid or in trial. A business never goes down from Cliente. Pure.
 */
export function liveTransition({signal,client,accountStatus,others=null}:{signal:LiveHospedaSignal;client:HospedaClientState|null;accountStatus:BusinessStatus;others?:HospedaStatusChange|null}):HospedaStatusChange|null {
 if(!client)return null;
 const unpaid=!client.firstPaymentAt;
 let ended=false;
 switch(signal.type){
  case 'payment.credited':return signal.firstPrincipalPayment&&accountStatus!=='client'?{status:'client',cause:HOSPEDA_CAUSES.firstPayment,trialEnded:false}:null;
  case 'trial.started':
   return client.trialStatus==='active'&&unpaid&&accountStatus!=='client'&&accountStatus!=='trial'&&others?.status!=='client'?{status:'trial',cause:HOSPEDA_CAUSES.trialStarted,trialEnded:false}:null;
  case 'trial.ended':ended=signal.outcome==='expired'&&client.trialStatus==='expired'&&unpaid;break;
  case 'subscription.status_changed':ended=signal.principal&&SUBSCRIPTION_LOST_STATUSES.includes(client.subscriptionStatus??'')&&unpaid&&client.trialStatus!=='active';break;
 }
 if(!ended||(accountStatus!=='trial'&&accountStatus!=='sold_pending')||others?.status==='client'||others?.status==='trial')return null;
 return {status:'interested',cause:HOSPEDA_CAUSES.trialEnded,trialEnded:true};
}

/** Rejection reasons of a pending sale resolved by a Hospeda link (no «Retomar» task: the business follows Hospeda). */
export const HOSPEDA_SALE_REJECTED_OTHER='Hospeda: atribuida a otro / sin vendedor';
/** The trial ended without payment: the sale did not happen (the `trial_ended` task follows it up). */
export const HOSPEDA_SALE_REJECTED_TRIAL='Hospeda: se le terminó la prueba sin pagar';

/**
 * What a confirmed link does with the business's pending sale (I4, §Flujo): another seller or «no es venta de un vendedor» → reject;
 * the same seller → confirm toward En prueba / Cliente, reject when the trial already ended without payment, and keep it pending while
 * Hospeda shows neither trial nor payment (it waits for the first payment). Emails compare without case. Pure.
 */
export function hospedaSaleDecision({saleSellerEmail,attribution,sellerEmail,target}:{saleSellerEmail:string|null;attribution:'seller'|'none';sellerEmail:string|null;target:BusinessStatus|null}):{action:'confirm'|'reject'|'keep';reason:string|null} {
 const same=attribution==='seller'&&!!sellerEmail&&!!saleSellerEmail&&sellerEmail.toLowerCase()===saleSellerEmail.toLowerCase();
 if(!same)return {action:'reject',reason:HOSPEDA_SALE_REJECTED_OTHER};
 if(target==='interested')return {action:'reject',reason:HOSPEDA_SALE_REJECTED_TRIAL};
 if(target==='trial'||target==='client')return {action:'confirm',reason:null};
 return {action:'keep',reason:null};
}

/** «En prueba hasta el 31/12/2026» (spec §Estado del negocio), in the Argentine calendar day of `endsAt`. */
export function trialUntilText({endsAt}:{endsAt:Date|string}):string {
 const [y,m,d]=localDay(new Date(endsAt)).split('-');
 return `En prueba hasta el ${Number(d)}/${Number(m)}/${y}`;
}
