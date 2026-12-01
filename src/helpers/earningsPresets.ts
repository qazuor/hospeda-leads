import {DEFAULT_COMPLEMENT_AMOUNT,DEFAULT_COMPLEMENT_PAYMENT,DEFAULT_UPGRADE_PAYMENT} from './earningsPolicy';
import {CELL_IDS,type CellId,type CellInput,type SimulatorInput} from './earningsSimulator';

/** Scenario part of a preset: everything except the start month and the sales months, which the user picks. */
export type PresetScenario=Pick<SimulatorInput,'cells'|'complement'|'upgrade'>;
/** One of the PDF example rhythms. */
export type EarningsPreset={readonly id:string;readonly label:string;readonly description:string;readonly scenario:PresetScenario};
type Vector=Readonly<Partial<Record<CellId,number>>>;
const AB='lodging:basic',AP='lodging:professional',AR='lodging:premium',EB='experiences:basic',EP='experiences:professional',ER='experiences:premium',CB='dining:basic',CP='dining:professional',CR='dining:premium';
/**
 * Builds per-cell inputs from milestone vectors (p1 = altas, p3 = p2 unless given, missing cells count as 0).
 * Only real dropouts stay explicit: a milestone equal to the previous one is left empty so it keeps inheriting
 * when the seller edits the sign-ups after loading the preset.
 */
const build=({altas,p2,p3,p6,fichas}:{altas:Vector;p2?:Vector;p3?:Vector;p6:Vector;fichas:Vector}):Readonly<Partial<Record<CellId,CellInput>>>=>Object.fromEntries(CELL_IDS.map(id=>{
 const a=altas[id]??0,two=p2?.[id]??a,three=p3?.[id]??two,six=p6[id]??0,drop=(value:number,previous:number)=>value===previous?null:value;
 return [id,{altas:a,p1:null,p2:drop(two,a),p3:drop(three,two),p6:drop(six,three),fichas:fichas[id]??0}];
}));
const extras=({complements,upgrades}:{complements:number;upgrades:number}):Pick<PresetScenario,'complement'|'upgrade'>=>({complement:{qty:complements,monthlyAmount:DEFAULT_COMPLEMENT_AMOUNT,paymentNumber:DEFAULT_COMPLEMENT_PAYMENT},upgrade:{qty:upgrades,target:AP,paymentNumber:DEFAULT_UPGRADE_PAYMENT}});
const fullAltas:Vector={[AB]:12,[AP]:2,[AR]:2,[EB]:6,[EP]:3,[ER]:2,[CB]:5,[CP]:2,[CR]:1};
const maxAltas:Vector={[AB]:21,[AP]:3,[AR]:4,[EB]:10,[EP]:5,[ER]:3,[CB]:9,[CP]:3,[CR]:2};
/** The five PDF rhythms. Abandonment splits by cell are deduced (spec 110 D5) to reproduce the PDF amounts. */
export const EARNINGS_PRESETS:readonly EarningsPreset[]=[
 {id:'low',label:'Poca venta',description:'5 altas por mes',scenario:{cells:build({altas:{[AB]:3,[EP]:1,[CB]:1},p2:{[AB]:2,[EP]:1,[CB]:1},p6:{[AB]:2,[EP]:1,[CB]:1},fichas:{[AB]:1}}),...extras({complements:0,upgrades:0})}},
 {id:'daily-basic',label:'Un Básico por día',description:'20 altas por mes',scenario:{cells:build({altas:{[AB]:20},p6:{[AB]:15},fichas:{}}),...extras({complements:0,upgrades:0})}},
 {id:'medium',label:'Venta media',description:'18 altas por mes',scenario:{cells:build({altas:{[AB]:8,[AP]:1,[EB]:4,[EP]:2,[CB]:2,[CP]:1},p2:{[AB]:6,[AP]:1,[EB]:4,[EP]:2,[CB]:2,[CP]:1},p6:{[AB]:6,[AP]:1,[EB]:3,[EP]:2,[CB]:1,[CP]:1},fichas:{[AB]:2,[CB]:1}}),...extras({complements:3,upgrades:2})}},
 {id:'full',label:'A full',description:'35 altas por mes',scenario:{cells:build({altas:fullAltas,p2:{...fullAltas,[AB]:9},p6:{[AB]:9,[AP]:2,[AR]:2,[EB]:6,[EP]:2,[ER]:0,[CB]:2,[CP]:2,[CR]:1},fichas:{[AB]:3,[EB]:1,[CB]:1}}),...extras({complements:6,upgrades:4})}},
 {id:'max-tier',label:'Tramo máximo',description:'60 altas por mes',scenario:{cells:build({altas:maxAltas,p6:{[AB]:16,[AP]:2,[AR]:3,[EB]:8,[EP]:4,[ER]:2,[CB]:6,[CP]:2,[CR]:2},fichas:{[AB]:5,[EB]:2,[CB]:2}}),...extras({complements:10,upgrades:7})}},
];
