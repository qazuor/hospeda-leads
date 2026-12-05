import {EARNINGS_PLANS,EARNINGS_PRICES,EARNINGS_VERTICALS,FEES_CHECKED_ON,PLAN_LABELS,TRIAL_DAYS,VERTICAL_LABELS,type EarningsVertical} from './earningsPolicy';
import {CELL_IDS,parseCellId,type CellId,type SimulatorFees} from './earningsSimulator';
import {HOSPEDA_CATALOG_VERTICALS,catalogPlanMonthlyMinor,type HospedaCatalog} from './hospedaContract';
import {localDay} from './workDates';

/**
 * Spec 113 P7 (§Catálogo de planes y precios): the plans and prices the simulator and the guide show. Built from the latest valid Hospeda
 * catalog, or from the fixed reference prices of `earningsPolicy.ts` when no valid catalog was ever stored. Pure: shared by the server
 * (`GET /_api/earnings/catalog`) and the pages. Amounts are whole pesos. Plans of different verticals are compared only by their position
 * (1st, 2nd, 3rd… by rank): Hospeda's slugs are per vertical (`owner-basico`, `venue-basico`…).
 */

/** A plan of a vertical, ordered by `rank`. `name` is the display name, without the vertical («Comer y salir Básico» → «Básico»). */
export type CatalogPlan={readonly slug:string;readonly name:string;readonly rank:number;readonly monthlyPrice:number};
/** A vertical the CRM sells, with the simulator id and label («Comer y salir» for `venue`). */
export type CatalogVertical={readonly vertical:EarningsVertical;readonly hospedaVertical:string;readonly label:string;readonly trialDays:number|null;readonly plans:readonly CatalogPlan[]};
/** A complement (add-on): `recurring` = charged every period of `cycle` (an open Hospeda cycle string), `price` per charge. */
export type CatalogAddon={readonly slug:string;readonly name:string;readonly price:number;readonly recurring:boolean;readonly cycle:string|null;readonly verticals:readonly EarningsVertical[]};
/** `GET /_api/earnings/catalog`. `fetchedAt` = last successful read from Hospeda (null for the fallback). */
export type EarningsCatalog={readonly source:'hospeda'|'fallback';readonly fetchedAt:Date|null;readonly verticals:readonly CatalogVertical[];readonly addons:readonly CatalogAddon[]};

/** Hospeda vertical → simulator vertical (spec 113 R1). */
const SIMULATOR_VERTICAL:Readonly<Record<(typeof HOSPEDA_CATALOG_VERTICALS)[number],EarningsVertical>>={accommodation:'lodging',experience:'experiences',venue:'dining'};
const HOSPEDA_VERTICAL:Readonly<Record<EarningsVertical,string>>={lodging:'accommodation',experiences:'experience',dining:'venue'};
/** Names a Hospeda plan may start with for each vertical (CRM label first); stripped from the display name. */
const VERTICAL_PREFIXES:Readonly<Record<EarningsVertical,readonly string[]>>={
 lodging:['Alojamiento','Accommodation','Alojamientos'],experiences:['Experiencias','Experiencia','Experience','Experiences'],dining:['Comer y salir','Gastronomía','Venue'],
};
/** After this long without a successful read, the pages show the date of the prices. */
export const CATALOG_STALE_MS=24*60*60*1000;
const pesos=(minor:number)=>Math.floor((minor+50)/100);
const fold=(text:string)=>text.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();

/** Display name of a plan: without a leading vertical name (case and accent insensitive). Keeps the original if nothing would remain. */
export function planDisplayName({name,vertical}:{name:string;vertical:EarningsVertical}):string {
 const trimmed=name.trim(),folded=fold(trimmed);
 for(const prefix of VERTICAL_PREFIXES[vertical]){
  const p=fold(prefix);
  if(folded.startsWith(p)&&/^[\s·:\-–—]+\S/.test(trimmed.slice(p.length)))return trimmed.slice(p.length).replace(/^[\s·:\-–—]+/,'');
 }
 return trimmed;
}

/** The reference catalog: fixed prices of `earningsPolicy.ts` (spec 110). */
export function fallbackEarningsCatalog():EarningsCatalog {
 return {source:'fallback',fetchedAt:null,addons:[],verticals:EARNINGS_VERTICALS.map(vertical=>({vertical,hospedaVertical:HOSPEDA_VERTICAL[vertical],label:VERTICAL_LABELS[vertical],trialDays:TRIAL_DAYS,
  plans:EARNINGS_PLANS.map((slug,rank)=>({slug,name:PLAN_LABELS[slug],rank,monthlyPrice:EARNINGS_PRICES[vertical][slug]}))}))};
}

/**
 * The CRM view of a Hospeda catalog: only the verticals the CRM sells, in simulator order; plans by rank (then name) with their monthly
 * price in ARS and display name; plans without an ARS price and repeated slugs are dropped, and so are verticals left without plans.
 */
export function earningsCatalogFromHospeda({catalog,fetchedAt}:{catalog:HospedaCatalog;fetchedAt:Date}):EarningsCatalog {
 const verticals=HOSPEDA_CATALOG_VERTICALS.flatMap(hospedaVertical=>{
  const source=catalog.verticals.find(v=>v.vertical===hospedaVertical);
  if(!source)return [];
  const vertical=SIMULATOR_VERTICAL[hospedaVertical],seen=new Set<string>();
  const plans=[...source.plans].sort((a,b)=>a.rank-b.rank||a.planName.localeCompare(b.planName,'es')).flatMap(plan=>{
   const monthly=catalogPlanMonthlyMinor({plan});
   if(monthly===null||seen.has(plan.planSlug))return [];
   seen.add(plan.planSlug);
   return [{slug:plan.planSlug,name:planDisplayName({name:plan.planName,vertical}),rank:plan.rank,monthlyPrice:pesos(monthly)}];
  });
  return plans.length?[{vertical,hospedaVertical,label:VERTICAL_LABELS[vertical],trialDays:source.trialDays,plans}]:[];
 });
 const addons=catalog.addons.filter(addon=>addon.currency==='ARS').map(addon=>({slug:addon.slug,name:addon.name,price:pesos(addon.priceMinor),recurring:addon.chargeKind==='PERIODICO',cycle:addon.cycle,
  verticals:addon.compatibleVerticals.flatMap(v=>Object.hasOwn(SIMULATOR_VERTICAL,v)?[SIMULATOR_VERTICAL[v as keyof typeof SIMULATOR_VERTICAL]]:[])}));
 return {source:'hospeda',fetchedAt,verticals,addons};
}

/** Simulator fees of a catalog (vertical × plan by rank), in display order. */
export const catalogFees=({catalog}:{catalog:EarningsCatalog}):SimulatorFees=>Object.fromEntries(catalog.verticals.flatMap(v=>v.plans.map(p=>[`${v.vertical}:${p.slug}`,p.monthlyPrice])));
/** Label of every cell of a catalog (`Alojamiento Básico`). */
export const catalogCellLabels=({catalog}:{catalog:EarningsCatalog}):Readonly<Record<CellId,string>>=>Object.fromEntries(catalog.verticals.flatMap(v=>v.plans.map(p=>[`${v.vertical}:${p.slug}`,`${v.label} ${p.name}`])));

/**
 * The PDF presets by rank position: reference cell (`lodging:basic`) → catalog cell of the same vertical and position (1st → basic,
 * 2nd → professional, 3rd → premium). Null (presets hidden) unless the three verticals are shown with at least three plans each.
 */
export function catalogPdfCells({catalog}:{catalog:EarningsCatalog}):Readonly<Record<CellId,CellId>>|null {
 const out:Record<CellId,CellId>={};
 for(const id of CELL_IDS){
  const {vertical,plan}=parseCellId({id}),v=catalog.verticals.find(item=>item.vertical===vertical),target=v?.plans[(EARNINGS_PLANS as readonly string[]).indexOf(plan)];
  if(!target)return null;
  out[id]=`${vertical}:${target.slug}`;
 }
 return out;
}

/** Plan columns of a table across verticals: position n holds the n-th plan (by rank) of every vertical. */
export function catalogPlanColumns({catalog}:{catalog:EarningsCatalog}):{position:number;name:string}[] {
 const width=Math.max(0,...catalog.verticals.map(v=>v.plans.length));
 return Array.from({length:width},(_,position)=>{
  const names=catalog.verticals.flatMap(v=>v.plans[position]?[v.plans[position]!.name]:[]),counts=new Map<string,number>();
  for(const name of names)counts.set(name,(counts.get(name)??0)+1);
  const name=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]?.[0]??`Plan ${position+1}`;
  return {position,name};
 });
}

const CYCLE_TEXT:Readonly<Record<string,string>>={monthly:'por mes',bimonthly:'cada 2 meses',quarterly:'por trimestre',semiannual:'por semestre',annual:'por año',yearly:'por año'};
/** «$ 10.000 por mes», «$ 90.000 por año», «$ 5.000 por única vez»; an unknown cycle shows only the price. */
export function addonPriceText({addon,format}:{addon:CatalogAddon;format:(amount:number)=>string}):string {
 if(!addon.recurring)return `${format(addon.price)} por única vez`;
 const cycle=addon.cycle?CYCLE_TEXT[addon.cycle.toLowerCase()]:undefined;
 return cycle?`${format(addon.price)} ${cycle}`:format(addon.price);
}

/** Free trial days shown in the guide: the catalog's (first vertical that has one), else the policy default. */
export const catalogTrialDays=({catalog}:{catalog:EarningsCatalog}):number=>catalog.verticals.find(v=>v.trialDays!==null&&v.trialDays>0)?.trialDays??TRIAL_DAYS;

/** `dd/mm/yyyy` of an instant in Argentina. */
const shortDate=(value:Date)=>{const [y,m,d]=localDay(value).split('-');return `${d}/${m}/${y}`;};
/**
 * Price notice of the simulator and the guide: «Precios de referencia del …» for the fallback, «Precios al …» when the last successful
 * read is more than 24 h old, nothing while the Hospeda prices are fresh.
 */
export function catalogNotice({catalog,now=new Date()}:{catalog:EarningsCatalog;now?:Date}):string|null {
 if(catalog.source==='fallback'||!catalog.fetchedAt)return `Precios de referencia del ${FEES_CHECKED_ON}.`;
 const fetchedAt=new Date(catalog.fetchedAt);
 return now.getTime()-fetchedAt.getTime()>CATALOG_STALE_MS?`Precios al ${shortDate(fetchedAt)}.`:null;
}
