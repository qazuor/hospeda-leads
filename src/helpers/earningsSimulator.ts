import {CONTINUITY_PAYMENT,EARNINGS_PLANS,EARNINGS_PRICES,EARNINGS_RATES,EARNINGS_VERTICALS,MAX_SALES_MONTHS,PLAN_LABELS,QUANTITY_PAYMENT,QUANTITY_TIERS,VERTICAL_LABELS,type EarningsPlan,type EarningsVertical} from './earningsPolicy';

/** Identifier of a vertical x plan cell, e.g. `lodging:basic`. The plan is any catalog slug (spec 113 P7: a new Hospeda plan needs no code). */
export type CellId=`${EarningsVertical}:${string}`;
/** The nine reference cells of the PDF (spec 110), in display order. */
export const CELL_IDS:readonly CellId[]=EARNINGS_VERTICALS.flatMap(v=>EARNINGS_PLANS.map(p=>`${v}:${p}` as CellId));
/** Splits a cell id into its vertical and plan slug. */
export const parseCellId=({id}:{id:CellId}):{vertical:EarningsVertical;plan:string}=>{const index=id.indexOf(':');return {vertical:id.slice(0,index) as EarningsVertical,plan:id.slice(index+1)};};
/** Human label of a reference cell (`Alojamiento Básico`); an unknown plan shows its slug. Catalog cells carry their own labels. */
export const cellLabel=({id}:{id:CellId}):string=>{const {vertical,plan}=parseCellId({id});return `${VERTICAL_LABELS[vertical]} ${PLAN_LABELS[plan as EarningsPlan]??plan}`;};
/**
 * Monthly fee in whole pesos of every cell the scenario can use, in display order (spec 113: the engine receives the fees, it never reads
 * fixed prices). Built from the Hospeda catalog, or from {@link REFERENCE_FEES} when there is none.
 */
export type SimulatorFees=Readonly<Partial<Record<CellId,number>>>;
/** The fixed reference fees of `earningsPolicy.ts` (spec 110 PDF): the fallback catalog and the fixture of the PDF parity tests. */
export const REFERENCE_FEES:SimulatorFees=Object.fromEntries(CELL_IDS.map(id=>{const {vertical,plan}=parseCellId({id});return [id,EARNINGS_PRICES[vertical][plan as EarningsPlan]];}));
/** Cells of a fee table, in its order. */
export const feeCells=({fees}:{fees:SimulatorFees}):CellId[]=>Object.keys(fees) as CellId[];

/** Per-cell scenario input. `p1`,`p2`,`p3`,`p6` empty (null/undefined) inherit the previous milestone; `p1` inherits `altas`. */
export type CellInput={readonly altas:number;readonly p1?:number|null;readonly p2?:number|null;readonly p3?:number|null;readonly p6?:number|null;readonly fichas:number};
/** Scenario input. Counts may be unsanitized (NaN, decimals): they are validated, never trusted. */
export type SimulatorInput={
 readonly startYear:number;readonly startMonth:number;readonly salesMonths:number;
 readonly cells:Readonly<Partial<Record<CellId,CellInput>>>;
 readonly complement:{readonly qty:number;readonly monthlyAmount:number;readonly paymentNumber:number};
 readonly upgrade:{readonly qty:number;readonly target:CellId;readonly paymentNumber:number};
};
/** Commission concepts, in display order. */
export const CONCEPTS=['payment1','payment2','ficha','quantity','complement','continuity','upgrade'] as const;
/** A commission concept. */
export type Concept=typeof CONCEPTS[number];
/** Spanish labels of the concepts. */
export const CONCEPT_LABELS:Readonly<Record<Concept,string>>={payment1:'1.er pago',payment2:'2.º pago',ficha:'Fichas completas',quantity:'Bono por cantidad',complement:'Complementos',continuity:'Bono por continuidad',upgrade:'Subas de plan'};
/** One amount in a calendar month, with the batch (sales month) it comes from. */
export type CalendarItem={readonly concept:Concept;readonly batch:string;readonly amount:number};
/** One calendar month with income. */
export type CalendarMonth={readonly key:string;readonly label:string;readonly total:number;readonly byConcept:Readonly<Record<Concept,number>>;readonly items:readonly CalendarItem[]};
/** Quantity info of one batch (sales month). */
/** Quantity info of one batch: `clients` = clients of the batch that made payment 1 (spec 113 P3). */
export type BatchInfo={readonly key:string;readonly label:string;readonly clients:number;readonly tierClients:number|null;readonly bonus:number;readonly nextTier:{readonly clients:number;readonly missing:number}|null};
/** Simulator output. When `errors` is not empty everything else is empty. */
export type SimulatorResult={readonly errors:Readonly<Record<string,string>>;readonly calendar:readonly CalendarMonth[];readonly totals:Readonly<Record<Concept,number>>;readonly total:number;readonly batches:readonly BatchInfo[]};

const MONTH_NAMES=['ene.','feb.','mar.','abr.','may.','jun.','jul.','ago.','sep.','oct.','nov.','dic.'] as const;
const isCount=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const monthIndex=({year,month}:{year:number;month:number})=>year*12+(month-1);
const monthKey=({index}:{index:number})=>`${Math.floor(index/12)}-${String(index%12+1).padStart(2,'0')}`;
/** Short Spanish label (`dic. 2026`) for a month index (year*12+month-1). */
export const monthLabel=({index}:{index:number}):string=>`${MONTH_NAMES[index%12]} ${Math.floor(index/12)}`;
/** `amount * rate / 100` rounded to the peso half up, like the real earnings engine (spec 113). */
export const percent=(amount:number,rate:number)=>Math.floor((2*amount*rate+100)/200);
/** Payment 2 of one client: the remainder of the monthly fee after payment 1, so both halves add up exactly (spec 113). */
export const secondHalf=(price:number)=>EARNINGS_RATES.payment1Percent+EARNINGS_RATES.payment2Percent===100?price-percent(price,EARNINGS_RATES.payment1Percent):percent(price,EARNINGS_RATES.payment2Percent);
const emptyTotals=():Record<Concept,number>=>({payment1:0,payment2:0,ficha:0,quantity:0,complement:0,continuity:0,upgrade:0});

/** Clients of the cell that reach each milestone, after inheritance. */
export type ResolvedCell={readonly altas:number;readonly p1:number;readonly p2:number;readonly p3:number;readonly p6:number;readonly fichas:number};
/** Clients alive at payment `n` for a resolved cell (p1 at 1, p2 at 2, p3 at 3-5, p6 from 6). */
export const aliveAt=({cell,payment}:{cell:ResolvedCell;payment:number}):number=>payment<=1?cell.p1:payment===2?cell.p2:payment<CONTINUITY_PAYMENT?cell.p3:cell.p6;

/** Resolves inheritance and validates one cell. Errors are written to `errors` under `cells.<id>.<field>`. */
function resolveCell({id,input,errors}:{id:CellId;input:CellInput|undefined;errors:Record<string,string>}):ResolvedCell{
 const at=(field:string)=>`cells.${id}.${field}`,altas=input?.altas??0;
 if(!isCount(altas)){errors[at('altas')]='Ingresá un número entero, 0 o más.';return {altas:0,p1:0,p2:0,p3:0,p6:0,fichas:0};}
 let previous=altas,previousName='las altas';const out:Record<'p1'|'p2'|'p3'|'p6',number>={p1:0,p2:0,p3:0,p6:0};
 for(const [field,label] of [['p1','el pago 1'],['p2','el pago 2'],['p3','el pago 3'],['p6','el pago 6']] as const){
  const raw=input?.[field];let value=previous;
  if(raw!==undefined&&raw!==null){
   if(!isCount(raw))errors[at(field)]='Ingresá un número entero, 0 o más.';
   else if(raw>previous)errors[at(field)]=`No puede superar ${previousName} (${previous}).`;
   else value=raw;
  }
  out[field]=value;previous=value;previousName=label;
 }
 const fichas=input?.fichas??0;let fichasOk=0;
 if(!isCount(fichas))errors[at('fichas')]='Ingresá un número entero, 0 o más.';
 else if(fichas>out.p1)errors[at('fichas')]=`No puede superar los clientes que hacen el pago 1 (${out.p1}).`;
 else fichasOk=fichas;
 return {altas,...out,fichas:fichasOk};
}

/** Validates the whole input and returns the resolved cells (or errors). */
function validate({input,fees}:{input:SimulatorInput;fees:SimulatorFees}):{errors:Record<string,string>;cells:Record<CellId,ResolvedCell>}{
 const errors:Record<string,string>={},cells={} as Record<CellId,ResolvedCell>,ids=feeCells({fees});
 if(!ids.length||ids.some(id=>!isCount(fees[id])))errors.fees='No hay tarifas válidas para calcular.';
 if(!Number.isInteger(input.startYear)||input.startYear<2000||input.startYear>2100)errors.startYear='Elegí un año válido.';
 if(!Number.isInteger(input.startMonth)||input.startMonth<1||input.startMonth>12)errors.startMonth='Elegí un mes válido.';
 if(!Number.isInteger(input.salesMonths)||input.salesMonths<1||input.salesMonths>MAX_SALES_MONTHS)errors.salesMonths=`Elegí entre 1 y ${MAX_SALES_MONTHS} meses.`;
 for(const id of ids)cells[id]=resolveCell({id,input:input.cells[id],errors});
 const sum=(payment:number)=>ids.reduce((acc,id)=>acc+aliveAt({cell:cells[id],payment}),0);
 const extra=(key:'complement'|'upgrade',qty:number,payment:number,what:string)=>{
  if(!isCount(qty))errors[`${key}.qty`]='Ingresá un número entero, 0 o más.';
  if(!Number.isInteger(payment)||payment<1||payment>12)errors[`${key}.paymentNumber`]='El número de pago va de 1 a 12.';
  else if(isCount(qty)&&qty>sum(payment))errors[`${key}.qty`]=`Solo hay ${sum(payment)} ${what} que llegan al pago ${payment} en cada tanda.`;
 };
 extra('complement',input.complement.qty,input.complement.paymentNumber,'clientes');
 if(!isCount(input.complement.monthlyAmount))errors['complement.monthlyAmount']='Ingresá un importe entero, 0 o más.';
 extra('upgrade',input.upgrade.qty,input.upgrade.paymentNumber,'clientes');
 if(fees[input.upgrade.target]===undefined)errors['upgrade.target']='Elegí el plan al que suben.';
 return {errors,cells};
}

/**
 * Computes the earnings calendar for a scenario. Payment n of a batch sold in month M falls in month M+n;
 * every sales month repeats the same batch, batches are computed independently and summed by calendar month.
 * Only the seller's own commissions are computed. Integer pesos only. The cells are the keys of `fees` (other input cells are ignored).
 */
export function simulateEarnings({input,fees}:{input:SimulatorInput;fees:SimulatorFees}):SimulatorResult{
 const {errors,cells}=validate({input,fees});
 if(Object.keys(errors).length)return {errors,calendar:[],totals:emptyTotals(),total:0,batches:[]};
 const start=monthIndex({year:input.startYear,month:input.startMonth}),months=new Map<number,{items:CalendarItem[]}>(),batches:BatchInfo[]=[];
 for(let offset=0;offset<input.salesMonths;offset+=1){
  const batchIndex=start+offset,batch=monthKey({index:batchIndex}),push=(payment:number,concept:Concept,amount:number)=>{
   if(amount<=0)return;const index=batchIndex+payment,entry=months.get(index)??{items:[]};entry.items.push({concept,batch,amount});months.set(index,entry);
  };
  let batchClients=0,p1Amount=0,p2Amount=0,fichaAmount=0,continuityAmount=0;
  for(const id of feeCells({fees})){
   const cell=cells[id],price=fees[id]??0;
   p1Amount+=cell.p1*percent(price,EARNINGS_RATES.payment1Percent);p2Amount+=cell.p2*secondHalf(price);
   fichaAmount+=cell.fichas*price;continuityAmount+=cell.p6*percent(price,EARNINGS_RATES.continuityPercent);batchClients+=cell.p1;
  }
  push(1,'payment1',p1Amount);push(1,'ficha',fichaAmount);push(2,'payment2',p2Amount);
  // Spec 113 P3: the batch counts the clients that made payment 1 (they contract that month), whatever they pay later; paid with payment 3.
  const tier=[...QUANTITY_TIERS].reverse().find(t=>batchClients>=t.clients),next=QUANTITY_TIERS.find(t=>batchClients<t.clients);
  push(QUANTITY_PAYMENT,'quantity',tier?.bonus??0);
  push(CONTINUITY_PAYMENT,'continuity',continuityAmount);
  push(input.complement.paymentNumber,'complement',input.complement.qty*input.complement.monthlyAmount);
  push(input.upgrade.paymentNumber,'upgrade',input.upgrade.qty*(fees[input.upgrade.target]??0));
  batches.push({key:batch,label:monthLabel({index:batchIndex}),clients:batchClients,tierClients:tier?.clients??null,bonus:tier?.bonus??0,nextTier:next?{clients:next.clients,missing:next.clients-batchClients}:null});
 }
 const totals=emptyTotals(),calendar:CalendarMonth[]=[...months.entries()].sort(([a],[b])=>a-b).map(([index,{items}])=>{
  const byConcept=emptyTotals();for(const item of items)byConcept[item.concept]+=item.amount;
  for(const concept of CONCEPTS)totals[concept]+=byConcept[concept];
  return {key:monthKey({index}),label:monthLabel({index}),total:CONCEPTS.reduce((acc,c)=>acc+byConcept[c],0),byConcept,items:[...items].sort((x,y)=>CONCEPTS.indexOf(x.concept)-CONCEPTS.indexOf(y.concept)||x.batch.localeCompare(y.batch))};
 });
 return {errors,calendar,totals,total:CONCEPTS.reduce((acc,c)=>acc+totals[c],0),batches};
}

/** Formats whole pesos for display, e.g. `$ 1.101.500`, with a non-breaking space so the sign never wraps alone. */
export const formatArs=({amount}:{amount:number}):string=>`$ ${amount.toLocaleString('es-AR')}`;
