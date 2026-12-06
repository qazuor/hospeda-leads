// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {catalogPlanMonthlyMinor,hospedaCatalogSchema,type HospedaCatalog} from './hospedaContract';
import {CATALOG_STALE_MS,addonPriceText,catalogCellLabels,catalogFees,catalogNotice,catalogPdfCells,catalogPlanColumns,catalogTrialDays,earningsCatalogFromHospeda,fallbackEarningsCatalog,planDisplayName} from './earningsCatalog';
import {productionCatalog} from '../../scripts/lib/hospedaFixtures';
import {CELL_IDS} from './earningsSimulator';
import {FEES_CHECKED_ON,TRIAL_DAYS} from './earningsPolicy';
import {REFERENCE_FEES} from './earningsSimulator';

const option=(cycleMonths:number,amount:number,billingCycle=cycleMonths===1?'monthly':cycleMonths===12?'annual':`${cycleMonths}m`)=>({billingOptionId:`bo-${billingCycle}-${amount}`,billingCycle,cycleMonths,amountMinor:amount*100,currency:'ARS'});
const plan=(slug:string,name:string,rank:number,options:ReturnType<typeof option>[],extra:Record<string,unknown>={})=>({planId:`p-${slug}`,planSlug:slug,planName:name,planVersionId:`pv-${slug}`,rank,options,...extra});
const pdfPlans=(basic:number,pro:number,premium:number)=>[plan('premium','Premium',3,[option(1,premium)]),plan('basic','Básico',1,[option(1,basic),option(12,basic*10)]),plan('professional','Profesional',2,[option(1,pro)])];
/** A catalog with the PDF prices, a partner vertical (never shown) and one complement. */
const raw=()=>({
 generatedAt:'2026-12-01T12:00:00.000Z',
 verticals:[
  {vertical:'venue',trialDays:30,plans:pdfPlans(30000,65000,80000)},
  {vertical:'accommodation',trialDays:30,plans:pdfPlans(18000,35000,65000)},
  {vertical:'experience',trialDays:null,plans:pdfPlans(15000,35000,50000)},
  {vertical:'partner',trialDays:null,plans:[plan('partner','Partner',1,[option(1,99000)])]},
 ],
 addons:[{addonId:'a1',slug:'destacado',name:'Destacado',chargeKind:'PERIODICO',cycle:'monthly',priceMinor:1000000,currency:'ARS',compatibleVerticals:['accommodation','partner'],extra:'ignored'}],
});
const parse=(value:unknown):HospedaCatalog=>hospedaCatalogSchema.parse(value);
const fetchedAt=new Date('2026-12-05T12:00:00.000Z');

describe('Hospeda catalog contract (spec 113 P7)',()=>{
 it('parses a valid catalog and strips unknown fields',()=>{
  const catalog=parse(raw());
  expect(catalog.verticals).toHaveLength(4);
  expect(catalog.addons[0]).not.toHaveProperty('extra');
 });
 it('rejects an invalid catalog (missing prices, negative amounts, bad dates)',()=>{
  expect(hospedaCatalogSchema.safeParse({...raw(),generatedAt:'ayer'}).success).toBe(false);
  const negative=raw();negative.verticals[0]!.plans[0]!.options[0]!.amountMinor=-1;
  expect(hospedaCatalogSchema.safeParse(negative).success).toBe(false);
  expect(hospedaCatalogSchema.safeParse({generatedAt:'2026-12-01T12:00:00.000Z'}).success).toBe(false);
 });
 it('accepts an unknown billing cycle string and decides by cycleMonths',()=>{
  const value=plan('basic','Básico',1,[option(2,36000,'bimonthly')]);
  const catalog=parse({...raw(),verticals:[{vertical:'accommodation',trialDays:30,plans:[value]}]});
  expect(catalog.verticals[0]!.plans[0]!.options[0]!.billingCycle).toBe('bimonthly');
  expect(catalogPlanMonthlyMinor({plan:catalog.verticals[0]!.plans[0]!})).toBe(1800000);
 });
 it('takes the monthly option, else monthlyListAmountMinor, else the shortest cycle divided by its months (half up)',()=>{
  const [p]=parse({...raw(),verticals:[{vertical:'accommodation',trialDays:30,plans:[
   plan('a','A',1,[option(12,180000),option(1,18000)]),
   plan('b','B',2,[option(12,180000)],{monthlyListAmountMinor:2000000}),
   plan('c','C',3,[option(12,100001),option(3,30001)]),
   plan('d','D',4,[]),
  ]}]}).verticals;
  expect(p!.plans.map(item=>catalogPlanMonthlyMinor({plan:item}))).toEqual([1800000,2000000,1000033,null]);
 });
});

describe('earnings catalog view',()=>{
 it('shows only the verticals the CRM sells, in simulator order, plans by rank, prices in pesos',()=>{
  const view=earningsCatalogFromHospeda({catalog:parse(raw()),fetchedAt});
  expect(view.source).toBe('hospeda');
  expect(view.verticals.map(v=>[v.vertical,v.label])).toEqual([['lodging','Alojamiento'],['experiences','Experiencias'],['dining','Comer y salir']]);
  expect(view.verticals[0]!.plans.map(p=>[p.slug,p.monthlyPrice])).toEqual([['basic',18000],['professional',35000],['premium',65000]]);
  expect(view.addons).toEqual([{slug:'destacado',name:'Destacado',price:10000,recurring:true,cycle:'monthly',verticals:['lodging']}]);
 });
 it('the PDF catalog gives the reference fees and allows the presets',()=>{
  const view=earningsCatalogFromHospeda({catalog:parse(raw()),fetchedAt});
  expect(catalogFees({catalog:view})).toEqual(REFERENCE_FEES);
  expect(catalogPdfCells({catalog:view})).toEqual(Object.fromEntries(CELL_IDS.map(id=>[id,id])));
  expect(catalogFees({catalog:fallbackEarningsCatalog()})).toEqual(REFERENCE_FEES);
 });
 it('a new Hospeda plan appears as a cell without code changes, in rank order',()=>{
  const value=raw();value.verticals[1]!.plans.push(plan('destacado','Destacado',4,[option(1,90000)]));
  const view=earningsCatalogFromHospeda({catalog:parse(value),fetchedAt});
  expect(Object.keys(catalogFees({catalog:view})).slice(0,4)).toEqual(['lodging:basic','lodging:professional','lodging:premium','lodging:destacado']);
  expect(catalogFees({catalog:view})['lodging:destacado']).toBe(90000);
  expect(catalogCellLabels({catalog:view})['lodging:destacado']).toBe('Alojamiento Destacado');
  expect(catalogPdfCells({catalog:view})?.['lodging:premium']).toBe('lodging:premium');
 });
 it('hides the presets when a vertical has fewer than three plans',()=>{
  const value=raw();value.verticals[2]!.plans=value.verticals[2]!.plans.filter(p=>p.planSlug!=='premium');
  const view=earningsCatalogFromHospeda({catalog:parse(value),fetchedAt});
  expect(catalogFees({catalog:view})['experiences:premium']).toBeUndefined();
  expect(catalogPdfCells({catalog:view})).toBeNull();
 });
 it('drops plans without options, repeated slugs and verticals left empty',()=>{
  const value=raw();value.verticals[0]!.plans=[plan('x','X',1,[])];value.verticals[1]!.plans.push(plan('basic','Básico bis',9,[option(1,1)]));
  const view=earningsCatalogFromHospeda({catalog:parse(value),fetchedAt});
  expect(view.verticals.map(v=>v.vertical)).toEqual(['lodging','experiences']);
  expect(view.verticals[0]!.plans).toHaveLength(3);
 });
});

describe('catalog notice',()=>{
 it('fallback → reference prices date',()=>{expect(catalogNotice({catalog:fallbackEarningsCatalog(),now:fetchedAt})).toBe(`Precios de referencia del ${FEES_CHECKED_ON}.`);});
 it('fresh Hospeda prices → no notice',()=>{
  const view=earningsCatalogFromHospeda({catalog:parse(raw()),fetchedAt});
  expect(catalogNotice({catalog:view,now:new Date(fetchedAt.getTime()+CATALOG_STALE_MS)})).toBeNull();
 });
 it('last read older than 24 h → «Precios al» with the Argentina date',()=>{
  const view=earningsCatalogFromHospeda({catalog:parse(raw()),fetchedAt:new Date('2026-12-02T02:00:00.000Z')});
  expect(catalogNotice({catalog:view,now:new Date('2026-12-05T12:00:00.000Z')})).toBe('Precios al 01/12/2026.');
 });
});

describe('production catalog shape (hospeda2 migration 0144)',()=>{
 const view=earningsCatalogFromHospeda({catalog:parse(productionCatalog()),fetchedAt});
 it('strips the vertical from the plan names and keeps the per-vertical slugs',()=>{
  expect(view.verticals.map(v=>[v.vertical,v.plans.map(p=>[p.slug,p.name])])).toEqual([
   ['lodging',[['owner-basico','Basic'],['owner-pro','Professional'],['owner-premium','Premium']]],
   ['experiences',[['experience-basico','Básico'],['experience-pro','Profesional'],['experience-premium','Premium']]],
   ['dining',[['venue-basico','Básico'],['venue-pro','Profesional'],['venue-premium','Premium']]],
  ]);
  expect(catalogCellLabels({catalog:view})['dining:venue-basico']).toBe('Comer y salir Básico');
 });
 it('applies the PDF presets by rank position, not by slug',()=>{
  const map=catalogPdfCells({catalog:view});
  expect(map?.['lodging:basic']).toBe('lodging:owner-basico');
  expect(map?.['dining:professional']).toBe('dining:venue-pro');
  expect(map?.['experiences:premium']).toBe('experiences:experience-premium');
  const fees=catalogFees({catalog:view});
  expect(CELL_IDS.map(id=>fees[map![id]])).toEqual(CELL_IDS.map(id=>REFERENCE_FEES[id]));
 });
 it('builds table columns by position across verticals, with the most common name',()=>{
  expect(catalogPlanColumns({catalog:view})).toEqual([{position:0,name:'Básico'},{position:1,name:'Profesional'},{position:2,name:'Premium'}]);
 });
});

describe('plan display name',()=>{
 it.each([
  ['Comer y salir Básico','dining','Básico'],['comer Y SALIR premium','dining','premium'],['Experiencias Premium','experiences','Premium'],['Experiencia: Plus','experiences','Plus'],
  ['Alojamiento Básico','lodging','Básico'],['Basic','lodging','Basic'],['Comer y salir','dining','Comer y salir'],['Gastronomía Pro','dining','Pro'],['Experienciales','experiences','Experienciales'],
 ] as const)('«%s» (%s) → «%s»',(name,vertical,expected)=>{expect(planDisplayName({name,vertical})).toBe(expected);});
 it('never repeats the vertical in the cell label',()=>{
  expect(Object.values(catalogCellLabels({catalog:earningsCatalogFromHospeda({catalog:parse(productionCatalog()),fetchedAt})})).some(label=>/Comer y salir Comer y salir|Experiencias Experiencias/.test(label))).toBe(false);
 });
});

describe('catalog details',()=>{
 const format=(amount:number)=>`$${amount}`;
 it('labels the addon cycle (never an annual one «por mes»)',()=>{
  const base={slug:'x',name:'X',price:90000,verticals:[]};
  expect(addonPriceText({addon:{...base,recurring:true,cycle:'annual'},format})).toBe('$90000 por año');
  expect(addonPriceText({addon:{...base,recurring:true,cycle:'monthly'},format})).toBe('$90000 por mes');
  expect(addonPriceText({addon:{...base,recurring:true,cycle:'weird'},format})).toBe('$90000');
  expect(addonPriceText({addon:{...base,recurring:false,cycle:null},format})).toBe('$90000 por única vez');
 });
 it('uses only ARS options and addons',()=>{
  const value=productionCatalog({addons:[{addonId:'u',slug:'usd',name:'USD',chargeKind:'PERIODICO',cycle:'monthly',priceMinor:100,currency:'USD',compatibleVerticals:['accommodation']}]});
  value.verticals[0]!.plans[0]!.options=[{billingOptionId:'usd',billingCycle:'monthly',cycleMonths:1,amountMinor:100,currency:'USD'},{billingOptionId:'ars',billingCycle:'annual',cycleMonths:12,amountMinor:24000000,currency:'ARS'}];
  value.verticals[0]!.plans[1]!.options=[{billingOptionId:'usd2',billingCycle:'monthly',cycleMonths:1,amountMinor:100,currency:'USD'}];
  const view=earningsCatalogFromHospeda({catalog:parse(value),fetchedAt});
  expect(view.verticals[0]!.plans.map(p=>[p.slug,p.monthlyPrice])).toEqual([['owner-basico',20000],['owner-premium',65000]]);
  expect(view.addons).toEqual([]);
 });
 it('takes the trial days from the catalog, else the policy',()=>{
  const value=productionCatalog();value.verticals[0]!.trialDays=15;
  expect(catalogTrialDays({catalog:earningsCatalogFromHospeda({catalog:parse(value),fetchedAt})})).toBe(15);
  expect(catalogTrialDays({catalog:fallbackEarningsCatalog()})).toBe(TRIAL_DAYS);
 });
});
