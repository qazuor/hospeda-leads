import {sql,type Kysely,type Transaction} from 'kysely';
import type {DB,Json} from './schema';
import {hospedaEarningsStartDate} from './hospedaConfig';
import {EARNING_VERTICALS} from './earningsReal';
import {earningsOf,loadClientFacts,reconcileClientEarnings} from './earningsLedger';
import {lockHospedaProcessor} from './hospedaProcessor';
import {businessCode} from './businessWorkflow';
import {formatArs} from './earningsSimulator';
import {WorkflowError} from './workflowHttp';
import type {DecideDecisionOutput,DecisionsOutput,HospedaDecisionItem,HospedaDecisionKind,decisionSchema} from '../endpoints/admin_hospeda_decisions.schema';
import type {z} from 'zod';

/**
 * Spec 113 phase 2a, «Para decidir» in «Clientes de Hospeda»: the cases only the admin can decide for a client attributed to a seller.
 * - Refund or chargeback of a payment that generated earnings → «¿Descontar al vendedor?» (R5, P9). Nothing is discounted on its own.
 * - New COMPLEMENTO subscription or plan upgrade → «¿Lo provocó el vendedor?» (D2, R7, P4). Nothing is paid on its own.
 * - The client back on a new PRINCIPAL chain after a previous one (P13) → «¿La vuelta la provocó el vendedor?». Yes = a new sale; no or
 *   undecided = the return generates nothing. It is listed when the engine offers the chain (`returnChains`: its first credit is on or
 *   after the start date, whatever the date of `subscription.created`), so a return that can earn is always decidable.
 * - P15: a chargeback Hospeda won (`payment.chargeback_reversed`) is never pending: undecided it disappears, decided it stays in the decided
 *   history with «Contracargo revertido a favor de Hospeda» and can no longer be changed (the reconciler already undid any discount).
 * Every decision recalculates the client's earnings under the processor lock. Without `HOSPEDA_EARNINGS_START_DATE` there is nothing to decide.
 */

type Trx=Transaction<DB>;
type Reader=Trx|Kysely<DB>;
type Actor={email:string;displayName:string};
type Row={eventId:string;type:string;occurredAt:Date;userId:string;vertical:string;data:Record<string,unknown>;linkId:string;accountId:string|null;accountName:string|null;
 sellerEmail:string|null;sellerName:string|null;decision:boolean|null;decidedAt:Date|null;decidedByName:string|null;note:string|null;reversed:boolean};
/** An item plus what the server needs to store its decision. */
type Internal=HospedaDecisionItem&{userId:string;subjectKey:string};

const QUESTIONS:Readonly<Record<HospedaDecisionKind,string>>={refund:'¿Descontar al vendedor?',complement:'¿Lo provocó el vendedor?',upgrade:'¿Lo provocó el vendedor?',return:'¿La vuelta la provocó el vendedor?'};
const str=(value:unknown)=>typeof value==='string'?value:null;
const kindOf=(row:Row):HospedaDecisionKind=>row.type==='payment.refunded'?'refund':row.type==='subscription.created'?(row.data.class==='PRINCIPAL'?'return':'complement'):'upgrade';
const subjectOf=(row:Row):string=>row.type==='payment.refunded'?str(row.data.refundId)??row.eventId:row.type==='subscription.created'?str(row.data.chainId)??'':str(row.data.toSubscriptionId)??'';
/** Why a decided case is closed for good (P15). */
export const CHARGEBACK_REVERSED_NOTE='Contracargo revertido a favor de Hospeda';
const planName=(value:unknown)=>value&&typeof value==='object'?str((value as {planName?:unknown}).planName):null;

/** «Devolución parcial de $ 6.000 del pago 1» / «Complemento Destacado» / «Suba de Básico a Profesional» / «Volvió con el plan Básico». */
function detailOf(row:Row):string {
 const d=row.data;
 if(row.type==='payment.refunded'){
  const what=d.kind==='chargeback'?'Contracargo':'Devolución';
  const amount=typeof d.amountMinor==='number'?formatArs({amount:Math.round(d.amountMinor/100)}):'';
  return `${what} ${d.partial?'parcial':'total'} de ${amount} del pago ${typeof d.sequence==='number'?d.sequence:'?'}`;
 }
 if(row.type==='subscription.created'&&d.class==='PRINCIPAL')return `Volvió con el plan ${planName(d.plan)??'nuevo'} después de dar de baja el anterior`;
 if(row.type==='subscription.created'){
  const addon=d.addon&&typeof d.addon==='object'?str((d.addon as {name?:unknown}).name):null;
  return addon?`Complemento ${addon}`:'Complemento nuevo';
 }
 return `Suba de ${planName(d.from)??'plan anterior'} a ${planName(d.to)??'plan nuevo'}`;
}

/** Which items to read: the waiting ones (all of them, never cut by a limit), the decided ones (newest first, capped) or both. */
type State='pending'|'decided'|'any';
/** Most decided items listed. */
const DECIDED_LIMIT=200;

/** Candidate events (processed, of a confirmed seller link of an earning vertical) with their stored decision. */
async function candidateRows(database:Reader,{startDate,eventId,state}:{startDate:Date;eventId?:string;state:State}):Promise<Row[]> {
 const result=await sql<Row>`SELECT e.event_id::text AS event_id,e.type,e.occurred_at,e.subject_user_id AS user_id,e.subject_vertical AS vertical,e.data,l.id::text AS link_id,
   l.account_id::text AS account_id,a.nombre AS account_name,l.seller_email,su.display_name AS seller_name,coalesce(rd.discount,m.seller_caused) AS decision,
   coalesce(rd.decided_at,m.decided_at) AS decided_at,du.display_name AS decided_by_name,coalesce(rd.note,m.note) AS note,cr.refund_event_id IS NOT NULL AS reversed
  FROM hospeda_events e
  JOIN hospeda_links l ON l.user_id=e.subject_user_id AND l.vertical=e.subject_vertical AND l.status='confirmed' AND l.attribution='seller'
  LEFT JOIN crm_accounts a ON a.id=l.account_id
  LEFT JOIN users su ON su.email=l.seller_email
  LEFT JOIN hospeda_refund_decisions rd ON e.type='payment.refunded' AND rd.link_id=l.id AND rd.refund_key=coalesce(e.data->>'refundId',e.event_id::text)
  LEFT JOIN hospeda_link_marks m ON m.link_id=l.id AND ((e.type='subscription.created' AND m.kind=(CASE WHEN e.data->>'class'='PRINCIPAL' THEN 'return' ELSE 'complement' END) AND m.subject_key=e.data->>'chainId')
   OR (e.type='subscription.plan_changed' AND m.kind='upgrade' AND m.subject_key=e.data->>'toSubscriptionId'))
  LEFT JOIN users du ON du.email=coalesce(rd.decided_by_email,m.decided_by_email)
  LEFT JOIN hospeda_chargeback_reversals cr ON e.type='payment.refunded' AND cr.refund_event_id=e.event_id
  WHERE e.processed_at IS NOT NULL AND e.skipped_at IS NULL AND e.version=1 AND l.vertical IN (${sql.join(EARNING_VERTICALS.map(v=>sql`${v}`))})
   AND ${eventId?sql`e.event_id=${eventId}::uuid`:sql`true`}
   AND ${state==='pending'?sql`coalesce(rd.discount,m.seller_caused) IS NULL AND cr.refund_event_id IS NULL`:state==='decided'?sql`coalesce(rd.discount,m.seller_caused) IS NOT NULL`:sql`true`}
   AND ((e.type='payment.refunded' AND e.data->>'creditId' IS NOT NULL)
    OR (e.type='subscription.created' AND e.data->>'class'='COMPLEMENTO' AND e.occurred_at>=${startDate})
    OR (e.type='subscription.created' AND e.data->>'class'='PRINCIPAL' AND e.data->>'succeedsSubscriptionId' IS NULL)
    OR (e.type='subscription.plan_changed' AND e.data->>'direction'='upgrade' AND e.occurred_at>=${startDate}))
  ORDER BY e.occurred_at DESC,e.seq DESC ${state==='decided'?sql`LIMIT ${DECIDED_LIMIT}`:sql``}`.execute(database);
 return result.rows;
}

/**
 * Items of «Para decidir» (one event, or all). A refund is an item only when its payment generated earnings for the current seller; a new
 * PRINCIPAL chain only when the engine sees it as a return (the client had a previous chain and it is not a sale paid again, P14).
 */
async function decisionItems(database:Reader,{eventId,state='any'}:{eventId?:string;state?:State}={}):Promise<Internal[]> {
 const startDate=hospedaEarningsStartDate();
 if(!startDate)return [];
 const rows=await candidateRows(database,{startDate,state,...(eventId?{eventId}:{})});
 const checked=rows.filter(r=>kindOf(r)==='refund'||kindOf(r)==='return');
 const facts=await loadClientFacts(database,[...new Map(checked.map(r=>[`${r.userId}\u0000${r.vertical}`,{userId:r.userId,vertical:r.vertical}])).values()]);
 const engine=new Map([...facts.entries()].map(([key,f])=>{const out=earningsOf({facts:f,startDate});return [key,{earning:new Set(out.earningCredits),returns:new Set(out.returnChains)}];}));
 const keep=(r:Row)=>{
  const kind=kindOf(r),client=engine.get(`${r.userId}\u0000${r.vertical}`);
  return kind==='refund'?!!client?.earning.has(str(r.data.creditId)??''):kind==='return'?!!client?.returns.has(str(r.data.chainId)??''):true;
 };
 return rows.filter(keep).map(r=>{
  const kind=kindOf(r);
  return {id:r.eventId,kind,occurredAt:r.occurredAt,vertical:r.vertical,linkId:r.linkId,account:r.accountId?{id:r.accountId,code:businessCode(r.accountId),name:r.accountName??''}:null,
   seller:r.sellerEmail?{email:r.sellerEmail,name:r.sellerName??r.sellerEmail}:null,detail:detailOf(r),question:QUESTIONS[kind],decision:r.decision,decidedAt:r.decidedAt,
   decidedByName:r.decidedByName,note:r.note,closedReason:r.reversed?CHARGEBACK_REVERSED_NOTE:null,userId:r.userId,subjectKey:subjectOf(r)};
 });
}

const publicItem=({userId:_u,subjectKey:_s,...item}:Internal):HospedaDecisionItem=>item;

/** «Para decidir»: waiting items, then the decided ones. */
export async function listHospedaDecisions(database:Reader):Promise<DecisionsOutput> {
 const [pending,decided]=await Promise.all([decisionItems(database,{state:'pending'}),decisionItems(database,{state:'decided'})]);
 return {pending:pending.map(publicItem),decided:decided.map(publicItem)};
}

/** Items waiting for the admin (navigation counter): every one of them, however old. */
export const pendingHospedaDecisions=async(database:Reader):Promise<number>=>(await decisionItems(database,{state:'pending'})).length;

/** Readable summary of a decision for the business journal. */
const summaryOf=(item:Internal,decision:boolean)=>item.kind==='refund'?`${item.detail}: ${decision?'se descuenta al vendedor':'no se descuenta al vendedor'}`
 :item.kind==='return'?`${item.detail}: ${decision?'la vuelta la provocó el vendedor (venta nueva)':'la vuelta no la provocó el vendedor'}`
 :`${item.detail}: ${decision?'lo provocó el vendedor (cuenta para sus ganancias)':'no lo provocó el vendedor'}`;

/**
 * Stores (or changes) one decision and recalculates the client's earnings, under the processor lock. 404 when the event does not exist,
 * 409 `DECISION_NOT_AVAILABLE` when it is no longer something to decide (other seller, no earnings, earnings off, a chargeback Hospeda won).
 */
export async function decideHospedaDecision(trx:Trx,{eventId,input,actor}:{eventId:string;input:z.output<typeof decisionSchema>;actor:Actor}):Promise<DecideDecisionOutput> {
 await lockHospedaProcessor(trx);
 const exists=await trx.selectFrom('hospedaEvents').select('eventId').where('eventId','=',eventId).executeTakeFirst();
 if(!exists)throw new WorkflowError('No encontramos ese caso de Hospeda.',404);
 const item=(await decisionItems(trx,{eventId}))[0];
 if(!item)throw new WorkflowError('Este caso ya no se decide: el cliente no está atribuido a un vendedor o ese pago no generó ganancias.',409,'DECISION_NOT_AVAILABLE');
 if(item.closedReason)throw new WorkflowError(`Este caso ya no se decide (${item.closedReason}).`,409,'DECISION_NOT_AVAILABLE');
 const note=input.note?.trim()||null;
 if(item.kind==='refund'){
  await trx.insertInto('hospedaRefundDecisions').values({linkId:item.linkId,refundKey:item.subjectKey,eventId,discount:input.decision,decidedByEmail:actor.email,note})
   .onConflict(oc=>oc.columns(['linkId','refundKey']).doUpdateSet({discount:input.decision,decidedByEmail:actor.email,decidedAt:sql`now()`,note,eventId})).execute();
 }else{
  await trx.insertInto('hospedaLinkMarks').values({linkId:item.linkId,kind:item.kind,subjectKey:item.subjectKey,sellerCaused:input.decision,decidedByEmail:actor.email,note})
   .onConflict(oc=>oc.columns(['linkId','kind','subjectKey']).doUpdateSet({sellerCaused:input.decision,decidedByEmail:actor.email,decidedAt:sql`now()`,note})).execute();
 }
 if(item.account)await trx.insertInto('crmCommercialJournal').values({accountId:item.account.id,action:'hospeda_link_decided',actorEmail:actor.email,actorName:actor.displayName,
  metadata:sql<Json>`${JSON.stringify({linkId:item.linkId,userId:item.userId,vertical:item.vertical,decision:item.kind,eventId,value:input.decision,summary:summaryOf(item,input.decision),before:item.decision,after:input.decision})}::text::jsonb`}).execute();
 const {inserted}=await reconcileClientEarnings(trx,{userId:item.userId,vertical:item.vertical});
 const fresh=(await decisionItems(trx,{eventId}))[0]??{...item,decision:input.decision,decidedAt:new Date(),decidedByName:actor.displayName,note};
 return {item:publicItem(fresh),inserted};
}
