// @vitest-environment node
import {describe,expect,it} from 'vitest';
import {EARNINGS_PRESETS} from './earningsPresets';
import {CELL_IDS,REFERENCE_FEES,percent,secondHalf,simulateEarnings,type CellId,type CellInput,type SimulatorInput} from './earningsSimulator';

const noExtras={complement:{qty:0,monthlyAmount:10000,paymentNumber:5},upgrade:{qty:0,target:'lodging:professional' as CellId,paymentNumber:9}};
const make=(cells:Partial<Record<CellId,CellInput>>,over:Partial<SimulatorInput>={}):SimulatorInput=>({startYear:2026,startMonth:12,salesMonths:1,cells,...noExtras,...over});
const basic=(altas:number,rest:Partial<CellInput>={}):Partial<Record<CellId,CellInput>>=>({'lodging:basic':{altas,fichas:0,...rest}});
const preset=(id:string,salesMonths:number):SimulatorInput=>{const found=EARNINGS_PRESETS.find(p=>p.id===id);if(!found)throw new Error(id);return {startYear:2026,startMonth:12,salesMonths,...found.scenario};};
const calendar=(input:SimulatorInput)=>Object.fromEntries(simulateEarnings({fees:REFERENCE_FEES,input}).calendar.map(m=>[m.key,m.total]));

/** PDF calendars (pages 4-18): month key -> amount, start December 2026. */
const PDF:Record<string,Record<string,number>>={
 'low-1':{'2027-01':77500,'2027-02':50500,'2027-06':30300},
 'low-2':{'2027-01':77500,'2027-02':128000,'2027-03':50500,'2027-06':30300,'2027-07':30300},
 'low-3':{'2027-01':77500,'2027-02':128000,'2027-03':128000,'2027-04':50500,'2027-06':30300,'2027-07':30300,'2027-08':30300},
 'daily-basic-1':{'2027-01':180000,'2027-02':180000,'2027-03':50000,'2027-06':81000},
 'daily-basic-2':{'2027-01':180000,'2027-02':360000,'2027-03':230000,'2027-04':50000,'2027-06':81000,'2027-07':81000},
 'daily-basic-3':{'2027-01':180000,'2027-02':360000,'2027-03':410000,'2027-04':230000,'2027-05':50000,'2027-06':81000,'2027-07':81000,'2027-08':81000},
 'medium-1':{'2027-01':283000,'2027-02':199000,'2027-03':50000,'2027-05':30000,'2027-06':105900,'2027-09':70000},
 'medium-2':{'2027-01':283000,'2027-02':482000,'2027-03':249000,'2027-04':50000,'2027-05':30000,'2027-06':135900,'2027-07':105900,'2027-09':70000,'2027-10':70000},
 'medium-3':{'2027-01':283000,'2027-02':482000,'2027-03':532000,'2027-04':249000,'2027-05':80000,'2027-06':135900,'2027-07':135900,'2027-08':105900,'2027-09':70000,'2027-10':70000,'2027-11':70000},
 'full-1':{'2027-01':634500,'2027-02':508500,'2027-03':100000,'2027-05':60000,'2027-06':237600,'2027-09':140000},
 'full-2':{'2027-01':634500,'2027-02':1143000,'2027-03':608500,'2027-04':100000,'2027-05':60000,'2027-06':297600,'2027-07':237600,'2027-09':140000,'2027-10':140000},
 'full-3':{'2027-01':634500,'2027-02':1143000,'2027-03':1243000,'2027-04':608500,'2027-05':160000,'2027-06':297600,'2027-07':297600,'2027-08':237600,'2027-09':140000,'2027-10':140000,'2027-11':140000},
 'max-tier-1':{'2027-01':1101500,'2027-02':921500,'2027-03':300000,'2027-05':100000,'2027-06':414900,'2027-09':245000},
 'max-tier-2':{'2027-01':1101500,'2027-02':2023000,'2027-03':1221500,'2027-04':300000,'2027-05':100000,'2027-06':514900,'2027-07':414900,'2027-09':245000,'2027-10':245000},
 'max-tier-3':{'2027-01':1101500,'2027-02':2023000,'2027-03':2323000,'2027-04':1221500,'2027-05':400000,'2027-06':514900,'2027-07':514900,'2027-08':414900,'2027-09':245000,'2027-10':245000,'2027-11':245000},
};
const PDF_TOTALS:Record<string,number>={'low-1':158300,'low-2':316600,'low-3':474900,'daily-basic-1':491000,'daily-basic-2':982000,'daily-basic-3':1473000,'medium-1':737900,'medium-2':1475800,'medium-3':2213700,'full-1':1680600,'full-2':3361200,'full-3':5041800,'max-tier-1':3082900,'max-tier-2':6165800,'max-tier-3':9248700};

describe('earnings simulator: PDF parity (start December 2026)',()=>{
 it.each(Object.keys(PDF))('%s matches the PDF calendar month by month',name=>{
  const index=name.lastIndexOf('-'),id=name.slice(0,index),months=Number(name.slice(index+1)),result=simulateEarnings({fees:REFERENCE_FEES,input:preset(id,months)});
  expect(result.errors).toEqual({});
  expect(Object.fromEntries(result.calendar.map(m=>[m.key,m.total]))).toEqual(PDF[name]);
  expect(result.total).toBe(PDF_TOTALS[name]);
 });
 it('splits the Tramo máximo January into payment 1 and ficha with the batch origin',()=>{
  const jan=simulateEarnings({fees:REFERENCE_FEES,input:preset('max-tier',1)}).calendar[0];
  expect(jan.byConcept.payment1).toBe(921500);expect(jan.byConcept.ficha).toBe(180000);expect(jan.items.every(i=>i.batch==='2026-12')).toBe(true);
 });
 it('reports tier info per batch',()=>{
  const {batches,totals}=simulateEarnings({fees:REFERENCE_FEES,input:preset('full',2)});
  expect(batches.map(b=>[b.key,b.clients,b.tierClients,b.bonus,b.nextTier])).toEqual([['2026-12',35,25,100000,{clients:40,missing:5}],['2027-01',35,25,100000,{clients:40,missing:5}]]);
  expect(totals.quantity).toBe(200000);
 });
});

describe('earnings simulator: edge cases',()=>{
 it('earns nothing with 0 altas',()=>{const r=simulateEarnings({fees:REFERENCE_FEES,input:make({})});expect(r.errors).toEqual({});expect(r.calendar).toEqual([]);expect(r.total).toBe(0);});
 it('a client who never makes payment 1 earns nothing, ficha included',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(3,{p1:0,fichas:0}))});expect(r.total).toBe(0);
  expect(simulateEarnings({fees:REFERENCE_FEES,input:make(basic(3,{p1:0,fichas:1}))}).errors['cells.lodging:basic.fichas']).toBeDefined();
 });
 it('dropout before payment 2 pays only the first half',()=>{expect(calendar(make(basic(2,{p2:0})))).toEqual({'2027-01':18000});});
 it('dropout before payment 3 pays both halves and no bonuses',()=>{expect(calendar(make(basic(2,{p3:0})))).toEqual({'2027-01':18000,'2027-02':18000});});
 it('dropout before payment 6 pays no continuity bonus',()=>{expect(calendar(make(basic(10,{p6:0})))).toEqual({'2027-01':90000,'2027-02':90000,'2027-03':50000});});
 it('continuity is 30% of the plan price per client reaching payment 6',()=>{expect(calendar(make(basic(1)))).toEqual({'2027-01':9000,'2027-02':9000,'2027-06':5400});});
 it.each([[9,0],[10,50000],[24,50000],[25,100000],[39,100000],[40,180000],[59,180000],[60,300000]])('%i clients with payment 1 in the batch give a %i bonus',(clients,bonus)=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(clients,{p6:0}))});expect(r.totals.quantity).toBe(bonus);
  expect(r.calendar.find(m=>m.key==='2027-03')?.byConcept.quantity??0).toBe(bonus);
 });
 it('counts the batch by payment 1 (spec 113 P3): later dropouts do not lower the bonus, paid with payment 3',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(10,{p2:4,p3:2,p6:0}))});
  expect([r.batches[0]?.clients,r.totals.quantity,r.calendar.find(m=>m.key==='2027-03')?.byConcept.quantity]).toEqual([10,50000,50000]);
 });
 it('rounds like the real engine: payment 1 half up, payment 2 the remainder, continuity half up',()=>{
  expect([percent(15001,50),secondHalf(15001),percent(15001,30),percent(18000,50)]).toEqual([7501,7500,4500,9000]);
 });
 it('reports how many clients are missing for the next tier',()=>{
  expect(simulateEarnings({fees:REFERENCE_FEES,input:make(basic(9))}).batches[0]).toMatchObject({tierClients:null,nextTier:{clients:10,missing:1}});
  expect(simulateEarnings({fees:REFERENCE_FEES,input:make(basic(60))}).batches[0]).toMatchObject({tierClients:60,nextTier:null});
 });
 it('evaluates each batch separately and overlaps their flows',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(20,{p6:0}),{salesMonths:2})});
  expect(Object.fromEntries(r.calendar.map(m=>[m.key,m.total]))).toEqual({'2027-01':180000,'2027-02':360000,'2027-03':230000,'2027-04':50000});
  expect(r.totals.quantity).toBe(100000);
 });
 it('rolls over the year',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(1,{p6:0}),{startYear:2026,startMonth:11,salesMonths:2})});
  expect(r.calendar.map(m=>m.key)).toEqual(['2026-12','2027-01','2027-02']);
  expect(r.calendar.map(m=>m.label)).toEqual(['dic. 2026','ene. 2027','feb. 2027']);
 });
 it('pays the complement and the upgrade at the chosen payment number',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(4),{complement:{qty:2,monthlyAmount:7000,paymentNumber:4},upgrade:{qty:1,target:'dining:premium',paymentNumber:12}})});
  expect(r.calendar.find(m=>m.key==='2027-04')?.byConcept.complement).toBe(14000);
  expect(r.calendar.find(m=>m.key==='2027-12')?.byConcept.upgrade).toBe(80000);
 });
 it('upgrade pays one monthly fee of the new plan (Básico to Profesional Alojamiento = 35.000)',()=>{
  expect(simulateEarnings({fees:REFERENCE_FEES,input:make(basic(1),{upgrade:{qty:1,target:'lodging:professional',paymentNumber:9}})}).totals.upgrade).toBe(35000);
 });
});

describe('earnings simulator: validation',()=>{
 const errorsOf=(input:SimulatorInput)=>simulateEarnings({fees:REFERENCE_FEES,input}).errors;
 it('rejects fichas above p1',()=>{expect(errorsOf(make(basic(5,{p1:3,fichas:4})))['cells.lodging:basic.fichas']).toMatch(/pago 1/);});
 it('accepts fichas equal to p1',()=>{expect(errorsOf(make(basic(5,{p1:3,fichas:3})))).toEqual({});});
 it('rejects a milestone above the previous one',()=>{
  expect(errorsOf(make(basic(5,{p1:4,p2:5})))['cells.lodging:basic.p2']).toBeDefined();
  expect(errorsOf(make(basic(5,{p3:2,p6:3})))['cells.lodging:basic.p6']).toBeDefined();
  expect(errorsOf(make(basic(5,{p1:6})))['cells.lodging:basic.p1']).toBeDefined();
 });
 it('lets empty milestones inherit the previous one',()=>{
  const r=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(5,{p2:3}))});expect(r.errors).toEqual({});expect(r.batches[0].clients).toBe(5);
 });
 it('caps complements and upgrades by the clients alive at that payment',()=>{
  const cells=basic(10,{p3:6,p6:2});
  expect(errorsOf(make(cells,{complement:{qty:7,monthlyAmount:10000,paymentNumber:5}}))['complement.qty']).toBeDefined();
  expect(errorsOf(make(cells,{complement:{qty:6,monthlyAmount:10000,paymentNumber:5}}))).toEqual({});
  expect(errorsOf(make(cells,{upgrade:{qty:3,target:'lodging:professional',paymentNumber:9}}))['upgrade.qty']).toBeDefined();
  expect(errorsOf(make(cells,{upgrade:{qty:2,target:'lodging:professional',paymentNumber:6}}))).toEqual({});
  expect(errorsOf(make(cells,{upgrade:{qty:3,target:'lodging:professional',paymentNumber:3}}))).toEqual({});
 });
 it('rejects invalid payment numbers, sales months, negatives and decimals without throwing',()=>{
  expect(errorsOf(make(basic(1),{complement:{qty:0,monthlyAmount:1,paymentNumber:13}}))['complement.paymentNumber']).toBeDefined();
  expect(errorsOf(make(basic(1),{upgrade:{qty:0,target:'lodging:basic',paymentNumber:0}}))['upgrade.paymentNumber']).toBeDefined();
  expect(errorsOf(make(basic(1),{salesMonths:13})).salesMonths).toBeDefined();
  expect(errorsOf(make(basic(1),{salesMonths:0})).salesMonths).toBeDefined();
  expect(errorsOf(make(basic(-1)))['cells.lodging:basic.altas']).toBeDefined();
  expect(errorsOf(make(basic(1.5)))['cells.lodging:basic.altas']).toBeDefined();
  const bad=simulateEarnings({fees:REFERENCE_FEES,input:make(basic(Number.NaN))});expect(bad.total).toBe(0);expect(bad.calendar).toEqual([]);
 });
 it('exposes only seller commissions (no Hospeda revenue fields)',()=>{
  expect(Object.keys(simulateEarnings({fees:REFERENCE_FEES,input:preset('low',1)})).sort()).toEqual(['batches','calendar','errors','total','totals']);
 });
 it('lets sign-ups added after loading a preset pay (presets keep only real dropouts explicit)',()=>{
  const base=preset('low',1),cells={...base.cells,'lodging:professional':{...base.cells['lodging:professional'],altas:5,fichas:0}};
  const result=simulateEarnings({fees:REFERENCE_FEES,input:{...base,cells}});
  expect(result.errors).toEqual({});
  expect(result.totals.payment1).toBe(59500+5*17500);
 });
 it('has nine cells',()=>{expect(CELL_IDS).toHaveLength(9);});
});

describe('earnings simulator: injected fees (spec 113 P7)',()=>{
 const fees={'lodging:basic':20000,'lodging:destacado':41000} as const;
 const upgradeOff={upgrade:{qty:0,target:'lodging:basic' as CellId,paymentNumber:9}};
 it('uses the fees it receives, never the fixed prices',()=>{
  const r=simulateEarnings({fees,input:make({'lodging:basic':{altas:1,fichas:1}},upgradeOff)});
  expect(r.calendar.map(m=>[m.key,m.total])).toEqual([['2027-01',30000],['2027-02',10000],['2027-06',6000]]);
 });
 it('a catalog plan the PDF does not have works as a cell and as an upgrade target',()=>{
  const r=simulateEarnings({fees,input:make({'lodging:destacado':{altas:1,fichas:0}},{upgrade:{qty:1,target:'lodging:destacado',paymentNumber:9}})});
  expect(r.errors).toEqual({});
  expect([r.totals.payment1,r.totals.payment2,r.totals.continuity,r.totals.upgrade]).toEqual([20500,20500,12300,41000]);
 });
 it('ignores input cells missing from the fees and rejects an upgrade target outside them',()=>{
  const r=simulateEarnings({fees,input:make(basic(5),upgradeOff)});
  expect(r.errors).toEqual({});expect(r.calendar.find(m=>m.key==='2027-01')?.byConcept.payment1).toBe(50000);
  const ignored=simulateEarnings({fees,input:make({'dining:premium':{altas:3,fichas:0}},upgradeOff)});
  expect(ignored.errors).toEqual({});expect(ignored.total).toBe(0);
  expect(simulateEarnings({fees,input:make(basic(1),{upgrade:{qty:0,target:'dining:premium',paymentNumber:9}})}).errors['upgrade.target']).toBeDefined();
 });
 it('rejects an empty or invalid fee table without throwing',()=>{
  expect(simulateEarnings({fees:{},input:make({})}).errors.fees).toBeDefined();
  expect(simulateEarnings({fees:{'lodging:basic':-1},input:make({})}).errors.fees).toBeDefined();
 });
});
