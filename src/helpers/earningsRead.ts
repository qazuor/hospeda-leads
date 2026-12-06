import {sql,type Kysely} from 'kysely';
import type {DB} from './schema';
import {hospedaEarningsStartDate} from './hospedaConfig';
import {addMonths,argentinaMonth,batchQuantityEarnings,type EarningConcept} from './earningsReal';
import {sellerClientEarnings,sellerKeyOf} from './earningsLedger';
import {businessCode} from './businessWorkflow';
import {WorkflowError} from './workflowHttp';
import {sellerPayoutSummary} from './sellerPayouts';
import type {BatchProgress,EarningsMonth,EarningsRow,MineOutput} from '../endpoints/earnings_mine.schema';
import type {AdminEarningsOutput} from '../endpoints/admin_hospeda_earnings.schema';

/**
 * Spec 113 phase 2a reads of the earnings ledger: «Mis ganancias» (the signed-in seller only) and the admin summary per seller.
 * Rows of the same month, concept, business (or batch) and retroactive marker are summed. Nothing here shows client amounts (D6).
 */

/** Longest range of «Mis ganancias», in months. */
export const MAX_EARNINGS_MONTHS=24;
type Grouped={sellerEmail:string;earnedMonth:string;concept:EarningConcept;amount:number;retroactive:boolean;accountId:string|null;accountName:string|null;vertical:string|null;batchMonth:string|null;chargebackReversed:boolean};

/**
 * P15: a positive clawback row written after Hospeda won the chargeback of its key (`clawback:<refund key>:…`). Rows written before the
 * reversal (the admin changing a discount to «no») keep their own label. `s.created_at>=r.created_at` relies on the compensating ledger rows
 * and the reversal row being written in the same transaction (the processor's event transaction): both take that transaction's now().
 */
const chargebackReversed=sql`(s.concept='clawback' AND s.amount>0 AND EXISTS(SELECT 1 FROM hospeda_chargeback_reversals r JOIN hospeda_events re ON re.event_id=r.refund_event_id
  WHERE starts_with(s.source_key,'clawback:'||coalesce(re.data->>'refundId',re.event_id::text)||':') AND s.created_at>=r.created_at))`;

const groupedSelect=sql`SELECT e.seller_email,e.earned_month,e.concept,sum(e.amount)::int AS amount,e.retroactive,e.account_id::text AS account_id,a.nombre AS account_name,e.vertical,
  CASE WHEN e.concept='quantity' THEN e.batch_month END AS batch_month,e.chargeback_reversed
 FROM (SELECT s.*,${chargebackReversed} AS chargeback_reversed FROM seller_earnings s) e LEFT JOIN crm_accounts a ON a.id=e.account_id`;
const groupBy=sql`GROUP BY e.seller_email,e.earned_month,e.concept,e.retroactive,e.account_id,a.nombre,e.vertical,CASE WHEN e.concept='quantity' THEN e.batch_month END,e.chargeback_reversed
 HAVING sum(e.amount)<>0`;
const toRow=(g:Grouped):EarningsRow=>({concept:g.concept,amount:g.amount,retroactive:g.retroactive,account:g.accountId?{id:g.accountId,code:businessCode(g.accountId),name:g.accountName??''}:null,vertical:g.vertical,batchMonth:g.batchMonth,chargebackReversed:g.chargebackReversed});
const ORDER:readonly EarningConcept[]=['payment1','payment2','ficha','continuity','complement','upgrade','quantity','clawback'];
const byConcept=(a:EarningsRow,b:EarningsRow)=>ORDER.indexOf(a.concept)-ORDER.indexOf(b.concept)||(a.account?.name??'').localeCompare(b.account?.name??'','es')||Number(a.retroactive)-Number(b.retroactive);

/** Months between two `YYYY-MM` (inclusive). */
const monthSpan=(from:string,to:string)=>{const [fy,fm]=from.split('-').map(Number) as [number,number],[ty,tm]=to.split('-').map(Number) as [number,number];return (ty-fy)*12+(tm-fm)+1;};

/**
 * «Mis ganancias» of one seller: the months from `from` to `to` that have rows (default: 5 months back to 6 ahead, so future milestones
 * already accrued show), the quantity bonus progress of the batches still open (this month and the two before), and her payouts and
 * balance (phase 2b). 400 for a bad range.
 */
export async function myEarnings(database:Kysely<DB>,{sellerEmail,from,to,now=new Date()}:{sellerEmail:string;from?:string;to?:string;now?:Date}):Promise<MineOutput> {
 const currentMonth=argentinaMonth(now);
 const start=from??addMonths({month:currentMonth,months:-5}),end=to??addMonths({month:currentMonth,months:6});
 if(start>end)throw new WorkflowError('El mes inicial tiene que ser anterior al final.',400);
 if(monthSpan(start,end)>MAX_EARNINGS_MONTHS)throw new WorkflowError(`Elegí un rango de hasta ${MAX_EARNINGS_MONTHS} meses.`,400);
 const startDate=hospedaEarningsStartDate();
 const rows=(await sql<Grouped>`${groupedSelect} WHERE lower(e.seller_email)=lower(${sellerEmail}) AND e.earned_month BETWEEN ${start} AND ${end} ${groupBy}`.execute(database)).rows;
 const months=new Map<string,EarningsMonth>();
 for(const g of rows){
  const month=months.get(g.earnedMonth)??{month:g.earnedMonth,total:0,rows:[]};
  month.total+=g.amount;month.rows.push(toRow(g));months.set(g.earnedMonth,month);
 }
 const clients=(await sellerClientEarnings(database,{sellerEmail,startDate})).map(({facts,out})=>({userId:facts.userId,vertical:facts.vertical,batches:out.batches}));
 const sellerKey=await sellerKeyOf(database,sellerEmail);
 const batches:BatchProgress[]=startDate?[0,-1,-2].map(offset=>{
  const batchMonth=addMonths({month:currentMonth,months:offset});
  const bonus=batchQuantityEarnings({sellerKey,batchMonth,clients});
  return {batchMonth,payMonth:bonus.payMonth,clients:bonus.clients,tier:bonus.tier,nextTier:bonus.nextTier};
 }).filter(b=>b.clients>0||b.batchMonth===currentMonth):[];
 const {payouts,balance}=await sellerPayoutSummary(database,{sellerEmail,now});
 return {from:start,to:end,currentMonth,enabled:!!startDate,payouts,balance,months:[...months.values()].sort((a,b)=>b.month.localeCompare(a.month)).map(m=>({...m,rows:m.rows.sort(byConcept)})),batches};
}

/** Admin summary of one month: total per seller (largest first) with the drill-down rows. */
export async function adminEarningsSummary(database:Kysely<DB>,{month,now=new Date()}:{month?:string;now?:Date}):Promise<AdminEarningsOutput> {
 const target=month??argentinaMonth(now);
 const rows=(await sql<Grouped>`${groupedSelect} WHERE e.earned_month=${target} ${groupBy}`.execute(database)).rows;
 const emails=[...new Set(rows.map(r=>r.sellerEmail))];
 const names=new Map(emails.length?(await database.selectFrom('users').select(['email','displayName']).where('email','in',emails).execute()).map(u=>[u.email,u.displayName]):[]);
 const sellers=new Map<string,AdminEarningsOutput['sellers'][number]>();
 for(const g of rows){
  const seller=sellers.get(g.sellerEmail)??{email:g.sellerEmail,name:names.get(g.sellerEmail)??g.sellerEmail,total:0,rows:[]};
  seller.total+=g.amount;seller.rows.push(toRow(g));sellers.set(g.sellerEmail,seller);
 }
 const list=[...sellers.values()].map(s=>({...s,rows:s.rows.sort(byConcept)})).sort((a,b)=>b.total-a.total||a.name.localeCompare(b.name,'es'));
 return {month:target,enabled:!!hospedaEarningsStartDate(),total:list.reduce((sum,s)=>sum+s.total,0),sellers:list};
}
