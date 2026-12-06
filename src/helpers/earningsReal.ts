import {CONTINUITY_PAYMENT,EARNINGS_RATES,QUANTITY_PAYMENT,QUANTITY_TIERS} from './earningsPolicy';
import {localDay} from './workDates';

/**
 * Spec 113 §Reglas de cálculo reales: the pure engine of real seller earnings. It never reads the database or the clock: the reconciler
 * (`earningsLedger.ts`) loads the facts, calls it and stores only the difference with the ledger. Two functions:
 * - `clientEarnings`: one Hospeda client (user + vertical) → its lines (payment 1 and 2, ficha, continuity, complement, upgrade, clawback).
 * - `batchQuantityEarnings`: one seller and batch → the quantity bonus lines.
 * Money is whole pesos; Hospeda amounts arrive in minor units (centavos). Months are `YYYY-MM` in Argentina.
 */

/** Concepts of the ledger (`seller_earnings.concept`). */
export const EARNING_CONCEPTS=['payment1','payment2','ficha','quantity','complement','continuity','upgrade','clawback'] as const;
/** A ledger concept. */
export type EarningConcept=(typeof EARNING_CONCEPTS)[number];
/** Spanish labels of the ledger concepts (Mis ganancias and the admin summary). */
export const EARNING_CONCEPT_LABELS:Readonly<Record<EarningConcept,string>>={payment1:'Venta inicial · pago 1',payment2:'Venta inicial · pago 2',ficha:'Ficha completa',
 quantity:'Bono por cantidad',complement:'Complemento',continuity:'Bono por continuidad',upgrade:'Suba de plan',clawback:'Descuento por devolución'};
/** Hospeda verticals that generate earnings today (P1: partner rules come later; tourist never earns). */
export const EARNING_VERTICALS=['accommodation','venue','experience'] as const;

/** A credited period of the client, as stored in `hospeda_payments`. */
export type RealCredit={
 creditId:string;chainId:string;subscriptionId:string;subscriptionClass:'PRINCIPAL'|'COMPLEMENTO';sequence:number;kind:'period'|'proration';
 creditedAt:Date;cycleMonths:number|null;monthlyListAmountMinor:number|null;chargedAmountMinor:number;
 /** Why the credit was released, or null. A release for `refund` keeps the credit: the refund decision governs (R5). */releaseReason:'refund'|'reimputed'|'other'|null;
 /** When it was released (starts the reimputation grace window), or null. */releasedAt:Date|null;
};
/**
 * A refund or chargeback of a credit with the admin decision (`null` = not decided yet: nothing is discounted). `reversed`: a chargeback
 * Hospeda won (P15, `payment.chargeback_reversed`); for earnings it never happened, whatever the decision.
 */
export type RealRefund={refundKey:string;creditId:string;amountMinor:number;executedAt:Date;discount:boolean|null;reversed?:boolean};
/**
 * An admin decision «¿Lo provocó el vendedor?» about the client. `subjectKey`: for a complement (D2) the complement chain id (its credits are
 * COMPLEMENTO credits of that chain); for an upgrade (R7, P12) the subscription id of the upgraded plan (PRINCIPAL credits of that
 * subscription); for a return (P13) the chain id of the new PRINCIPAL chain the client came back on.
 */
export type RealExtra={kind:'complement'|'upgrade'|'return';subjectKey:string;sellerCaused:boolean|null};

/** Facts of one client. */
export type ClientEarningsInput={
 userId:string;vertical:string;linkConfirmed:boolean;attribution:'seller'|'none'|null;commissionBase:'list'|'charged';fichaCompleta:boolean;
 /** P2: first instant whose credits count; null = earnings off (no lines). */startDate:Date|null;
 credits:readonly RealCredit[];refunds:readonly RealRefund[];extras:readonly RealExtra[];
 /** The reconciliation instant (only for the reimputation grace window). */now:Date;
};
/** One line the engine says the client generated. `factMonth`: Argentina month of the fact; the reconciler decides where it lands. */
export type EarningLine={concept:EarningConcept;amount:number;sourceKey:string;factMonth:string;creditId:string|null;
 /** Batch of the sale the line belongs to (P3), or null. */batchMonth:string|null};
/** A batch the client counts in: one per sale (its first sale, a return the seller caused, a sale paid again after a refund). */
export type ClientBatch={month:string;counted:boolean};
/** Engine output for one client. */
export type ClientEarningsOutput={
 lines:EarningLine[];
 /** Argentina month of the first counting payment 1 (the batch, P3), or null when the client earns nothing. */batchMonth:string|null;
 /** Counts in that first batch for the quantity bonus (false after a discounted full refund of payment 1, P9). */counted:boolean;
 /** Every batch of the client, one per sale (P13, P14). */batches:ClientBatch[];
 /** Credits that generated at least one line (the refunds the admin must decide about). */earningCredits:string[];
 /** PRINCIPAL chains the client came back on after a previous chain (P13): each one is a «¿La vuelta la provocó el vendedor?» decision. */returnChains:string[];
};

/** Argentina month (`YYYY-MM`) of an instant. */
export const argentinaMonth=(value:Date):string=>localDay(value).slice(0,7);
/** `YYYY-MM` plus `months` (may be negative). */
export function addMonths({month,months}:{month:string;months:number}):string {
 const [y,m]=month.split('-').map(Number) as [number,number];
 const total=y*12+(m-1)+months;
 return `${Math.floor(total/12)}-${String(total%12+1).padStart(2,'0')}`;
}
/** Integer division rounded half up (away from zero for negatives). */
export function divHalfUp({value,by}:{value:number;by:number}):number {
 const sign=value<0?-1:1,abs=Math.abs(value);
 return sign*Math.floor((2*abs+by)/(2*by));
}
/** `amount * percent / 100`, rounded to the peso half up. */
const percentOf=(amount:number,percent:number)=>divHalfUp({value:amount*percent,by:100});

const EMPTY:ClientEarningsOutput={lines:[],batchMonth:null,counted:false,batches:[],earningCredits:[],returnChains:[]};
const earnsVertical=(vertical:string)=>(EARNING_VERTICALS as readonly string[]).includes(vertical);
/** A credit that still counts: a `refund` release stays (the admin decides), a reimputed / other release does not (Hospeda re-credits it). */
const live=(c:RealCredit)=>c.releaseReason===null||c.releaseReason==='refund';
const byTime=(a:RealCredit,b:RealCredit)=>a.creditedAt.getTime()-b.creditedAt.getTime()||a.sequence-b.sequence||a.creditId.localeCompare(b.creditId);
const cycleOf=(c:RealCredit)=>Math.max(1,c.cycleMonths??1);
/** Days a reimputed / other release is held as live while Hospeda credits the period again. */
export const REIMPUTE_GRACE_DAYS=30;
/** Days a new chain may start after a discounted full refund of payment 1 and still be the same sale paid again (P14). */
export const REPAYMENT_WINDOW_DAYS=30;
/** Argentina calendar days from `from` to `to` (negative when `to` is earlier). */
export function argentinaDaysBetween({from,to}:{from:Date;to:Date}):number {
 const day=(d:Date)=>{const [y,m,dd]=localDay(d).split('-').map(Number) as [number,number,number];return Date.UTC(y,m-1,dd);};
 return Math.round((day(to)-day(from))/86_400_000);
}
/** True when a reimputed / other release is past its grace window: more than {@link REIMPUTE_GRACE_DAYS} Argentina calendar days. */
export const reimputeGraceExpired=({releasedAt,now}:{releasedAt:Date;now:Date}):boolean=>argentinaDaysBetween({from:releasedAt,to:now})>REIMPUTE_GRACE_DAYS;

/**
 * The period credits that count, one per class + chain + sequence. A reimputation releases a credit and credits the same period again
 * with a new creditId: the fact did not move, so the re-credit keeps the ORIGINAL credit's instant (month and batch). While the re-credit
 * has not arrived the released credit is held as live for {@link REIMPUTE_GRACE_DAYS} Argentina calendar days from its release; after that, without a
 * re-credit, it stops counting (and the reconciler compensates). `alias` maps every credit of a period to the one that represents it.
 */
function effectiveCredits({credits,now}:{credits:readonly RealCredit[];now:Date}):{credits:RealCredit[];alias:Map<string,string>} {
 const groups=new Map<string,RealCredit[]>();
 for(const c of credits){
  if(c.kind!=='period')continue;
  const key=`${c.subscriptionClass}\u0000${c.chainId}\u0000${c.sequence}`;
  groups.set(key,[...(groups.get(key)??[]),c]);
 }
 const out:RealCredit[]=[],alias=new Map<string,string>();
 for(const group of groups.values()){
  const sorted=[...group].sort(byTime);
  const pick=sorted.find(live)??sorted.find(c=>c.releasedAt!==null&&!reimputeGraceExpired({releasedAt:c.releasedAt,now}));
  if(!pick)continue;
  out.push({...pick,creditedAt:sorted[0]!.creditedAt});
  for(const c of group)alias.set(c.creditId,pick.creditId);
 }
 return {credits:out,alias};
}

/** Monthly fee in pesos of a credit: list (monthly list amount of the period's plan) or charged (amount charged / cycle months). */
function monthlyFee({credit,base}:{credit:RealCredit;base:'list'|'charged'}):number {
 if(base==='list'&&credit.monthlyListAmountMinor!==null)return divHalfUp({value:credit.monthlyListAmountMinor,by:100});
 return divHalfUp({value:credit.chargedAmountMinor,by:100*cycleOf(credit)});
}

type Covered=RealCredit&{firstMonth:number;lastMonth:number};

/**
 * A sale of the client: consecutive PRINCIPAL credits from a payment 1, with the refund that took it out (P9), if any. `kind`: its first
 * sale, a return the seller caused (P13) or the same sale paid again after a refund (P14). `endsAt`: when it stopped being the active sale
 * (the refund that took it out, or the start of the next chain); complements bought inside that window belong to it.
 */
type Sale={credits:RealCredit[];suffix:string;counts:boolean;out:RealRefund|null;kind:'first'|'return'|'repaid';endsAt:number};

/** The discounted refund that completes a full refund of `credit` (cumulative), or null. */
function fullRefundOf({credit,refunds}:{credit:RealCredit;refunds:ReadonlyMap<string,RealRefund[]>}):RealRefund|null {
 if(credit.chargedAmountMinor<=0)return null;
 let cumulative=0;
 for(const refund of refunds.get(credit.creditId)??[]){cumulative+=refund.amountMinor;if(cumulative>=credit.chargedAmountMinor)return refund;}
 return null;
}

/**
 * Splits the ordered PRINCIPAL credits into sales. Hospeda allows one PRINCIPAL subscription per user + vertical, so chains never overlap:
 * a chain is a plan-change history (contract §6) and a different chain is a later subscription. The first sale starts at the first credit
 * with sequence 1 and follows its chain. Then:
 * - P9: when payment 1 was fully refunded and discounted the sale ends at that refund. Only when the subscription stopped there (no other
 *   credit of the sale before the refund) is the next credit a repayment (P14, no decision): the next credit of the same chain, or the first
 *   credit of a new chain within {@link REPAYMENT_WINDOW_DAYS} Argentina days after the refund. When the subscription kept going the client
 *   stays out: its later credits never become a new payment 1.
 * - P13: any other chain (a later one, one credited before the refund, one more than 30 days after it) is a return. It starts a new sale
 *   only when the admin said the seller caused it; otherwise the whole chain generates nothing and the old count does not continue. Only
 *   chains whose first credit is on or after the start date are offered as returns (`returnChains`); earlier ones generate nothing.
 * - P15 + P14: when Hospeda won a full chargeback of payment 1 (`reversedFull`) on a chain that stopped there, a new chain whose first
 *   credit (sequence 1) is within {@link REPAYMENT_WINDOW_DAYS} Argentina days after the chargeback continues the same sale: the client paid
 *   again while the chargeback was open. Covered months, batch and ficha stay those of the sale; it is never a return. Later, it is.
 * A sale whose payment 1 is before the start date earns nothing (P2), but it still shapes what comes next.
 */
function splitSales({principal,start,refunds,reversedFull,extras,startDate}:{principal:readonly RealCredit[];start:number;refunds:ReadonlyMap<string,RealRefund[]>;reversedFull:ReadonlyMap<string,RealRefund>;extras:readonly RealExtra[];startDate:Date}):{sales:Sale[];returnChains:string[]} {
 const sales:Sale[]=[],returnChains:string[]=[];
 const suffixOf=(c:RealCredit)=>`:s${c.chainId}.${c.sequence}`;
 let index=start,suffix='',kind:Sale['kind']='first';
 while(index<principal.length){
  const first=principal[index]!;
  const counts=first.creditedAt>=startDate;
  const out=counts?fullRefundOf({credit:first,refunds}):null;
  let end=index+1;
  while(end<principal.length&&principal[end]!.chainId===first.chainId&&(!out||principal[end]!.creditedAt<=out.executedAt))end++;
  const reversed=!out&&counts&&end===index+1?reversedFull.get(first.creditId):undefined,following=principal[end];
  if(reversed&&following&&following.chainId!==first.chainId&&following.sequence===1){
   const days=argentinaDaysBetween({from:reversed.executedAt,to:following.creditedAt});
   if(days>=0&&days<=REPAYMENT_WINDOW_DAYS)while(end<principal.length&&principal[end]!.chainId===following.chainId)end++;
  }
  const sale:Sale={credits:principal.slice(index,end),suffix,counts,out,kind,endsAt:out?out.executedAt.getTime():principal[end]?.creditedAt.getTime()??Infinity};
  sales.push(sale);
  if(out){
   const next=principal[end];
   const stopped=end===index+1;
   if(stopped&&next){
    const sameChain=next.chainId===first.chainId;
    const days=argentinaDaysBetween({from:out.executedAt,to:next.creditedAt});
    if(sameChain||(days>=0&&days<=REPAYMENT_WINDOW_DAYS&&next.sequence===1)){index=end;suffix=suffixOf(next);kind='repaid';continue;}
   }
   // Out for good on this chain: its later credits are dropped (renewals never become a new payment 1).
   while(end<principal.length&&principal[end]!.chainId===first.chainId)end++;
  }else if(sale.endsAt===Infinity)break;
  // The next chain is a return: a new sale only when the seller caused it; else every chain is skipped until one is.
  index=end;
  while(index<principal.length){
   const chainFirst=principal[index]!,chain=chainFirst.chainId;
   const offered=chainFirst.creditedAt>=startDate;
   if(offered)returnChains.push(chain);
   if(offered&&extras.some(e=>e.kind==='return'&&e.subjectKey===chain&&e.sellerCaused===true))break;
   while(index<principal.length&&principal[index]!.chainId===chain)index++;
  }
  if(index<principal.length){suffix=suffixOf(principal[index]!);kind='return';}
 }
 return {sales,returnChains};
}

/**
 * Lines of one client. Nothing unless the link is confirmed with seller attribution, the vertical earns (P1) and a start date is set (P2).
 * Credits go through `effectiveCredits` (reimputations keep the original instant; a release is held 30 days). PRINCIPAL credits are
 * ordered by chain (chains by their first credit) and then by sequence, never by credited instant, and split into sales (`splitSales`:
 * the first one, a return the seller caused P13, a sale paid again after a refund P14). The first sale keeps the plain keys; a later sale
 * adds `:s<chain>.<sequence>` of its payment 1 and has its own batch. A sale whose payment 1 predates the start date earns nothing (D4,
 * P2). Within a sale every credit covers `cycleMonths` consecutive months (R3, P8: only covered months count, never the cycle name), so
 * each milestone pays once and a long-cycle renewal pays nothing (P5):
 * - payment1: 50% of the monthly fee of payment 1, in its month. ficha: one monthly fee with the first counting payment 1, once per client
 *   (D3); clawed back by a discounted full refund and paid again with a P14 repayment.
 * - payment2: the remainder of payment 1's fee when month 2 is covered by payment 1, by a payment on the same fee or by a higher fee (P12:
 *   the upgrade money only comes through the upgrade decision); 50% of the lower fee after a downgrade (R7). Month of the payment covering
 *   month 2 (payment 1's month + 1 for a long cycle).
 * - continuity: 30% of payment 1's fee (D1, original plan) for the payment covering month 6: payment 1's month + 5 when payment 1
 *   covers it, else the month of the payment that covers it.
 * - complement / upgrade: one monthly fee of the first credit of the complement chain / upgraded subscription, in its month, only when
 *   the admin said the seller caused it (D2, P4), and only inside a counting sale (the sale of the upgrade's credit, the sale active when
 *   the complement was bought).
 * - clawback: for each refund the admin chose to discount and Hospeda did not win back (P15), the proportional share (refund / charged) of every line of that credit (P9);
 *   several partial refunds use the cumulative share so they never exceed the line. A discounted full refund of payment 1 takes that sale
 *   out: every line of it is compensated and it stops counting for the quantity bonus.
 */
export function clientEarnings(input:ClientEarningsInput):ClientEarningsOutput {
 const {userId,vertical,startDate,commissionBase:base}=input;
 if(!input.linkConfirmed||input.attribution!=='seller'||!earnsVertical(vertical)||!startDate)return EMPTY;
 const {credits:effective,alias}=effectiveCredits({credits:input.credits,now:input.now});
 const chainStart=new Map<string,number>();
 for(const c of effective)if(c.subscriptionClass==='PRINCIPAL')chainStart.set(c.chainId,Math.min(chainStart.get(c.chainId)??Infinity,c.creditedAt.getTime()));
 const principal=effective.filter(c=>c.subscriptionClass==='PRINCIPAL').sort((a,b)=>chainStart.get(a.chainId)!-chainStart.get(b.chainId)!||a.chainId.localeCompare(b.chainId)||a.sequence-b.sequence||a.creditId.localeCompare(b.creditId));
 const originIndex=principal.findIndex(c=>c.sequence===1);
 if(originIndex<0)return EMPTY;
 const refunds=groupRefunds(input.refunds.map(r=>({...r,creditId:alias.get(r.creditId)??r.creditId})));
 const creditById=new Map(effective.map(c=>[c.creditId,c]));
 // P15: the earliest reversed chargeback that covered all of a credit (a chargeback is always the full payment).
 const reversedFull=new Map<string,RealRefund>();
 for(const r of input.refunds){
  const creditId=alias.get(r.creditId)??r.creditId,c=creditById.get(creditId);
  if(!r.reversed||!c||c.chargedAmountMinor<=0||r.amountMinor<c.chargedAmountMinor)continue;
  const prev=reversedFull.get(creditId);
  if(!prev||r.executedAt<prev.executedAt)reversedFull.set(creditId,{...r,creditId});
 }
 const {sales,returnChains}=splitSales({principal,start:originIndex,refunds,reversedFull,extras:input.extras,startDate});
 const client=`${userId}:${vertical}`;
 const lines:EarningLine[]=[];
 const add=(line:EarningLine)=>{if(line.amount!==0)lines.push(line);};
 const saleOf=new Map<string,number>(),batchOf:(string|null)[]=[];
 // Ficha (D3): once per client. A discounted full refund claws it back; a P14 repayment pays it again (net: once). A return never repeats it.
 let fichaPaid=false,fichaLive=false;
 sales.forEach((sale,n)=>{
  for(const c of sale.credits)saleOf.set(c.creditId,n);
  if(!sale.counts){batchOf.push(null);return;}
  const series:Covered[]=[];
  let next=1;
  for(const credit of sale.credits){series.push({...credit,firstMonth:next,lastMonth:next+cycleOf(credit)-1});next+=cycleOf(credit);}
  const cover=(month:number)=>series.find(c=>c.firstMonth<=month&&month<=c.lastMonth);
  const factMonth=(credit:Covered,month:number)=>addMonths({month:argentinaMonth(credit.creditedAt),months:credit.firstMonth===1?month-1:0});
  const first=series[0]!,batchMonth=argentinaMonth(first.creditedAt),key=`${client}${sale.suffix}`;
  batchOf.push(batchMonth);
  const fee1=monthlyFee({credit:first,base});
  const half1=percentOf(fee1,EARNINGS_RATES.payment1Percent);
  add({concept:'payment1',amount:half1,sourceKey:`payment1:${key}`,factMonth:factMonth(first,1),creditId:first.creditId,batchMonth});
  if(input.fichaCompleta&&(!fichaPaid||(sale.kind==='repaid'&&!fichaLive))){
   add({concept:'ficha',amount:fee1,sourceKey:`ficha:${client}${fichaPaid?sale.suffix:''}`,factMonth:factMonth(first,1),creditId:first.creditId,batchMonth});
   fichaLive=!sale.out;
  }else if(sale.out)fichaLive=false;
  fichaPaid=true;
  const second=cover(2);
  if(second){
   const fee2=second===first?fee1:monthlyFee({credit:second,base});
   add({concept:'payment2',amount:fee2>=fee1?fee1-half1:percentOf(fee2,EARNINGS_RATES.payment2Percent),sourceKey:`payment2:${key}`,factMonth:factMonth(second,2),creditId:second.creditId,batchMonth});
  }
  const sixth=cover(CONTINUITY_PAYMENT);
  if(sixth)add({concept:'continuity',amount:percentOf(fee1,EARNINGS_RATES.continuityPercent),sourceKey:`continuity:${key}`,factMonth:factMonth(sixth,CONTINUITY_PAYMENT),creditId:sixth.creditId,batchMonth});
 });
 const lineSale=new Map<string,number>();
 for(const extra of input.extras){
  if(extra.sellerCaused!==true||extra.kind==='return')continue;
  const credit=effective.filter(c=>c.creditedAt>=startDate&&(extra.kind==='complement'
   ?c.subscriptionClass==='COMPLEMENTO'&&c.chainId===extra.subjectKey:c.subscriptionClass==='PRINCIPAL'&&c.subscriptionId===extra.subjectKey)).sort(byTime)[0];
  if(!credit)continue;
  // Both follow the sale rules: an upgrade belongs to the sale of its credit, a complement to the sale active when it was bought. Bought
  // during a return that generates nothing, after an out and before a repayment, or in a sale before the start date → nothing.
  const at=credit.creditedAt.getTime();
  const sale=extra.kind==='upgrade'?saleOf.get(credit.creditId):sales.findIndex(s=>s.credits[0]!.creditedAt.getTime()<=at&&at<s.endsAt);
  if(sale===undefined||sale<0||!sales[sale]!.counts)continue;
  const sourceKey=`${extra.kind}:${client}:${extra.subjectKey}`;
  lineSale.set(sourceKey,sale);
  add({concept:extra.kind,amount:monthlyFee({credit,base}),sourceKey,factMonth:argentinaMonth(credit.creditedAt),creditId:credit.creditId,batchMonth:batchOf[sale]??null});
 }
 const earned=[...lines];
 const saleOfLine=(line:EarningLine)=>lineSale.get(line.sourceKey)??(line.creditId?saleOf.get(line.creditId):undefined);
 // Clawbacks (P9): cumulative proportional share per credit, never before the month of the line it compensates.
 const clawed=new Map<string,number>();
 /** Concept part of a clawback key: the concept, plus the subject for complements and upgrades (a client may have several). */
 const tag=(line:EarningLine)=>line.concept==='complement'||line.concept==='upgrade'?`${line.concept}:${line.sourceKey.slice(`${line.concept}:${client}:`.length)}`:line.concept;
 for(const [creditId,list] of refunds){
  const credit=creditById.get(creditId);
  if(!credit||credit.chargedAmountMinor<=0)continue;
  const own=earned.filter(l=>l.creditId===creditId);
  let cumulative=0;
  for(const refund of list){
   const before=cumulative;
   cumulative=Math.min(credit.chargedAmountMinor,cumulative+refund.amountMinor);
   for(const line of own){
    const amount=divHalfUp({value:line.amount*cumulative,by:credit.chargedAmountMinor})-divHalfUp({value:line.amount*before,by:credit.chargedAmountMinor});
    if(!amount)continue;
    clawed.set(line.sourceKey,(clawed.get(line.sourceKey)??0)+amount);
    add({concept:'clawback',amount:-amount,sourceKey:`clawback:${refund.refundKey}:${tag(line)}`,factMonth:maxMonth(argentinaMonth(refund.executedAt),line.factMonth),creditId:null,batchMonth:line.batchMonth});
   }
  }
 }
 sales.forEach((sale,n)=>{
  if(!sale.out)return;
  for(const line of earned){
   if(saleOfLine(line)!==n)continue;
   const rest=line.amount-(clawed.get(line.sourceKey)??0);
   if(rest)add({concept:'clawback',amount:-rest,sourceKey:`clawback:${sale.out.refundKey}:${tag(line)}`,factMonth:maxMonth(argentinaMonth(sale.out.executedAt),line.factMonth),creditId:null,batchMonth:line.batchMonth});
  }
 });
 const batches=sales.flatMap((sale,n)=>batchOf[n]?[{month:batchOf[n]!,counted:!sale.out}]:[]);
 if(!batches.length)return {...EMPTY,returnChains};
 const earning=new Set(earned.map(l=>l.creditId).filter((id):id is string=>!!id));
 // Every credit of an earning period (the original of a reimputation included), so a refund of either reaches «Para decidir».
 return {lines,batchMonth:batches[0]!.month,counted:batches[0]!.counted,batches,returnChains,
  earningCredits:input.credits.filter(c=>earning.has(alias.get(c.creditId)??c.creditId)).map(c=>c.creditId)};
}

/** Discounted refunds per credit, in execution order. A reversed chargeback (P15) is left out, so its discount is undone. */
function groupRefunds(refunds:readonly RealRefund[]):Map<string,RealRefund[]> {
 const groups=new Map<string,RealRefund[]>();
 for(const refund of [...refunds].filter(r=>r.discount===true&&!r.reversed&&r.amountMinor>0).sort((a,b)=>a.executedAt.getTime()-b.executedAt.getTime()||a.refundKey.localeCompare(b.refundKey))){
  groups.set(refund.creditId,[...(groups.get(refund.creditId)??[]),refund]);
 }
 return groups;
}

/** The later of two `YYYY-MM` months. */
export const maxMonth=(a:string,b:string):string=>a>b?a:b;

/** A client of a seller as the quantity bonus sees it. */
export type BatchClient={userId:string;vertical:string;batches:readonly ClientBatch[]};
/** Quantity bonus of one seller and batch: the lines, how many clients count and the next tier. */
export type BatchQuantityOutput={lines:EarningLine[];clients:number;payMonth:string;tier:{clients:number;bonus:number}|null;nextTier:{clients:number;bonus:number}|null};

/**
 * Quantity bonus (P3, Q8) of one seller and batch (the Argentina month of the clients' payment 1). Counts the distinct clients of that
 * batch that made payment 1 and still count (a discounted full refund of payment 1 removes one), whatever they paid later. The bonus is the
 * highest tier reached (not cumulative) and is paid in the month of payment 3 of the batch (`batch + 2`). It is written as one line per
 * reached tier with the step over the previous tier (`quantity:<sellerKey>:<batch>:<tier>`), so the lines of a batch always add up to the
 * bonus of its highest tier and dropping below a tier compensates only that step.
 */
export function batchQuantityEarnings({sellerKey,batchMonth,clients}:{/** Stable seller id (`u<users.id>`), never the email: an email change must not move the keys. */sellerKey:string;batchMonth:string;clients:readonly BatchClient[]}):BatchQuantityOutput {
 const count=new Set(clients.filter(c=>c.batches.some(b=>b.counted&&b.month===batchMonth)).map(c=>`${c.userId}\u0000${c.vertical}`)).size;
 const payMonth=addMonths({month:batchMonth,months:QUANTITY_PAYMENT-1});
 const lines:EarningLine[]=[];
 let previous=0,tier:{clients:number;bonus:number}|null=null;
 for(const step of QUANTITY_TIERS){
  if(count<step.clients)break;
  lines.push({concept:'quantity',amount:step.bonus-previous,sourceKey:`quantity:${sellerKey}:${batchMonth}:${step.clients}`,factMonth:payMonth,creditId:null,batchMonth});
  previous=step.bonus;tier={clients:step.clients,bonus:step.bonus};
 }
 const nextTier=QUANTITY_TIERS.find(step=>count<step.clients);
 return {lines,clients:count,payMonth,tier,nextTier:nextTier?{clients:nextTier.clients,bonus:nextTier.bonus}:null};
}

/** A stored ledger row, as the planner compares it. */
export type StoredEarning={sellerEmail:string;sourceKey:string;concept:EarningConcept;amount:number;earnedMonth:string;batchMonth:string|null;accountId:string|null};
/** A line the engine wants in the ledger for a seller. */
export type DesiredEarning=EarningLine&{sellerEmail:string;accountId:string|null};
/** A row the reconciler must insert. */
export type PlannedEarning={sellerEmail:string;sourceKey:string;concept:EarningConcept;amount:number;earnedMonth:string;batchMonth:string|null;retroactive:boolean;accountId:string|null};

/** Fact key of a stored row: its source key without the `#<n>` adjustment suffix. */
export const baseSourceKey=(sourceKey:string):string=>sourceKey.replace(/#\d+$/,'');

/**
 * The rows that make the ledger match the engine (§Correcciones y retroactivos). Per seller and fact key it inserts the difference
 * between what the engine wants and what is stored: nothing when they match (reprocessing never duplicates), a positive row for a new
 * or larger fact, a compensating negative row when a fact shrinks or disappears (another seller, a correction, a refund). Past rows are
 * never touched. A row lands in `max(fact month, current month)`; it is `retroactive` when that is not its fact month or when it
 * adjusts an earlier row. Adjustments use `<key>#<n>` (n = rows already stored for the fact), so `(seller, source_key)` stays unique.
 */
export function planLedger({desired,stored,currentMonth}:{desired:readonly DesiredEarning[];stored:readonly StoredEarning[];currentMonth:string}):PlannedEarning[] {
 type Group={sum:number;count:number;last:StoredEarning|null;want:DesiredEarning|null};
 const groups=new Map<string,Group>();
 const group=(sellerEmail:string,key:string)=>{const id=`${sellerEmail}\u0000${key}`;let g=groups.get(id);if(!g){g={sum:0,count:0,last:null,want:null};groups.set(id,g);}return g;};
 for(const row of stored){
  const g=group(row.sellerEmail,baseSourceKey(row.sourceKey));
  g.sum+=row.amount;g.count++;
  if(!g.last||row.earnedMonth>=g.last.earnedMonth)g.last=row;
 }
 for(const line of desired){const g=group(line.sellerEmail,line.sourceKey);g.want={...line,amount:(g.want?.amount??0)+line.amount};}
 const planned:PlannedEarning[]=[];
 for(const [id,g] of groups){
  const diff=(g.want?.amount??0)-g.sum;
  if(!diff)continue;
  const [sellerEmail,key]=id.split('\u0000') as [string,string];
  // The engine's line when it still wants the fact; else the latest stored row of the fact it compensates.
  const source=g.want?{concept:g.want.concept,factMonth:g.want.factMonth,batchMonth:g.want.batchMonth,accountId:g.want.accountId}
   :{concept:g.last!.concept,factMonth:g.last!.earnedMonth,batchMonth:g.last!.batchMonth,accountId:g.last!.accountId};
  const earnedMonth=maxMonth(source.factMonth,currentMonth);
  planned.push({sellerEmail,sourceKey:g.count?`${key}#${g.count}`:key,concept:source.concept,amount:diff,earnedMonth,batchMonth:source.batchMonth,
   retroactive:earnedMonth!==source.factMonth||g.count>0,accountId:source.accountId});
 }
 return planned.sort((a,b)=>a.sellerEmail.localeCompare(b.sellerEmail)||a.sourceKey.localeCompare(b.sourceKey));
}
