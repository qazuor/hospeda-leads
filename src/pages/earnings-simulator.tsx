import {useMemo,useState,type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {NumberInput} from '@mantine/core';
import {BookOpen,Info} from 'lucide-react';
import {Button} from '../components/Button';
import {CrmNativeSelect} from '../components/ui/CrmNativeSelect';
import {CrmEmptyState} from '../components/ui/CrmEmptyState';
import {EARNINGS_PLANS,EARNINGS_VERTICALS,DEFAULT_COMPLEMENT_AMOUNT,DEFAULT_COMPLEMENT_PAYMENT,DEFAULT_UPGRADE_PAYMENT,FEES_CHECKED_ON,MAX_SALES_MONTHS,PLAN_LABELS,VERTICAL_LABELS} from '../helpers/earningsPolicy';
import {EARNINGS_PRESETS} from '../helpers/earningsPresets';
import {CELL_IDS,CONCEPTS,CONCEPT_LABELS,cellLabel,formatArs,monthLabel,simulateEarnings,type CellId,type CellInput,type SimulatorInput} from '../helpers/earningsSimulator';
import {localDay} from '../helpers/workDates';
import layout from '../components/ui/CrmLayout.module.css';
import styles from './earnings-simulator.module.css';

type Field='' | number;
type Draft={altas:Field;p1:Field;p2:Field;p3:Field;p6:Field;fichas:Field};
type State={year:Field;month:number;salesMonths:Field;cells:Record<CellId,Draft>;complement:{qty:Field;monthlyAmount:Field;paymentNumber:Field};upgrade:{qty:Field;target:CellId;paymentNumber:Field}};
const MILESTONES=[['p1','Pago 1'],['p2','Pago 2'],['p3','Pago 3'],['p6','Pago 6']] as const;
const MONTHS=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const emptyDraft=():Draft=>({altas:'',p1:'',p2:'',p3:'',p6:'',fichas:''});
const blank=({year,month}:{year:number;month:number}):State=>({year,month,salesMonths:1,cells:Object.fromEntries(CELL_IDS.map(id=>[id,emptyDraft()])) as Record<CellId,Draft>,complement:{qty:'',monthlyAmount:DEFAULT_COMPLEMENT_AMOUNT,paymentNumber:DEFAULT_COMPLEMENT_PAYMENT},upgrade:{qty:'',target:'lodging:professional',paymentNumber:DEFAULT_UPGRADE_PAYMENT}});
const num=(value:Field)=>value===''?0:value;
const optional=(value:Field)=>value===''?null:value;
const required=(value:Field)=>value===''?Number.NaN:value;
const toInput=({state}:{state:State}):SimulatorInput=>({
 startYear:required(state.year),startMonth:state.month,salesMonths:required(state.salesMonths),
 cells:Object.fromEntries(CELL_IDS.map(id=>{const d=state.cells[id];return [id,{altas:num(d.altas),p1:optional(d.p1),p2:optional(d.p2),p3:optional(d.p3),p6:optional(d.p6),fichas:num(d.fichas)} satisfies CellInput];})),
 complement:{qty:num(state.complement.qty),monthlyAmount:num(state.complement.monthlyAmount),paymentNumber:required(state.complement.paymentNumber)},
 upgrade:{qty:num(state.upgrade.qty),target:state.upgrade.target,paymentNumber:required(state.upgrade.paymentNumber)},
});
const fromPreset=({id,base}:{id:string;base:State}):State=>{
 const preset=EARNINGS_PRESETS.find(p=>p.id===id);if(!preset)return base;
 const cells=Object.fromEntries(CELL_IDS.map(cell=>{const c=preset.scenario.cells[cell];return [cell,{altas:c?.altas??'',p1:c?.p1??'',p2:c?.p2??'',p3:c?.p3??'',p6:c?.p6??'',fichas:c?.fichas??''}];})) as Record<CellId,Draft>;
 return {...base,cells,complement:{...preset.scenario.complement,qty:preset.scenario.complement.qty||''},upgrade:{...preset.scenario.upgrade,qty:preset.scenario.upgrade.qty||''}};
};
const fieldName=(path:string)=>{
 const cell=path.match(/^cells\.(.+:.+)\.(\w+)$/);
 if(cell){const names:Record<string,string>={altas:'altas',p1:'pago 1',p2:'pago 2',p3:'pago 3',p6:'pago 6',fichas:'fichas'};return `${cellLabel({id:cell[1] as CellId})} (${names[cell[2]]??cell[2]})`;}
 return ({startYear:'Año de inicio',startMonth:'Mes de inicio',salesMonths:'Meses de venta','complement.qty':'Complementos (cantidad)','complement.monthlyAmount':'Complementos (importe)','complement.paymentNumber':'Complementos (número de pago)','upgrade.qty':'Subas (cantidad)','upgrade.target':'Subas (plan nuevo)','upgrade.paymentNumber':'Subas (número de pago)'} as Record<string,string>)[path]??path;
};
function Num({value,onChange,label,invalid,prefix}:{value:Field;onChange:(value:Field)=>void;label:string;invalid?:boolean;prefix?:string}){
 return <NumberInput value={value} onChange={next=>onChange(typeof next==='number'?next:'')} allowDecimal={false} allowNegative={false} hideControls min={0} size="xs" inputMode="numeric" aria-label={label} error={invalid} prefix={prefix} thousandSeparator={prefix?".":undefined} decimalSeparator="," classNames={{input:styles.num}}/>;
}

/** Earnings simulator: the seller builds a hypothetical scenario and sees the estimated monthly calendar of commissions. */
export default function EarningsSimulatorPage(){
 const [state,setState]=useState<State>(()=>{const today=localDay();return blank({year:Number(today.slice(0,4)),month:Number(today.slice(5,7))});});
 const result=useMemo(()=>simulateEarnings({input:toInput({state})}),[state]);
 const invalid=(path:string)=>path in result.errors,errorList=Object.entries(result.errors);
 const setCell=(id:CellId,field:keyof Draft,value:Field)=>setState(s=>({...s,cells:{...s.cells,[id]:{...s.cells[id],[field]:value}}}));
 const hasData=CELL_IDS.some(id=>num(state.cells[id].altas)>0);
 return <main className={styles.shell}>
  <header className={layout.pageHeading}><div><span className={layout.eyebrow}>HERRAMIENTAS</span><h1>Simulador de ganancias</h1><p>Armá un escenario de ventas y mirá cuánto cobrarías mes a mes. Es una estimación para planificar, no una promesa de cobro.</p></div><div className={layout.pageHeaderActions}><Button variant="outline" size="sm" asChild><Link to="/earnings/guide"><BookOpen size={16}/> Cómo funcionan las ganancias</Link></Button></div></header>
  <div className={styles.columns}>
   <section className={styles.form} aria-label="Tu escenario">
    <article className={styles.card}><h2>Ejemplos</h2><p className={styles.help}>Cargá un ejemplo de la guía comercial. Reemplaza lo que tenés armado.</p><div className={styles.presets}>{EARNINGS_PRESETS.map(p=><Button key={p.id} variant="outline" size="sm" onClick={()=>setState(s=>fromPreset({id:p.id,base:s}))}>{p.label}<small> · {p.description}</small></Button>)}<Button variant="ghost" size="sm" onClick={()=>setState(s=>blank({year:num(s.year)||2026,month:s.month}))}>Empezar de cero</Button></div></article>
    <article className={styles.card}><h2>Cuándo y cuánto tiempo</h2><div className={styles.when}>
     <CrmNativeSelect label="Mes de inicio" value={String(state.month)} onChange={e=>setState(s=>({...s,month:Number(e.currentTarget.value)}))} data={MONTHS.map((label,i)=>({value:String(i+1),label}))}/>
     <label className={styles.field}>Año<Num label="Año de inicio" value={state.year} onChange={year=>setState(s=>({...s,year}))} invalid={invalid('startYear')}/></label>
     <label className={styles.field}>Meses de venta (1 a {MAX_SALES_MONTHS})<Num label="Meses de venta" value={state.salesMonths} onChange={salesMonths=>setState(s=>({...s,salesMonths}))} invalid={invalid('salesMonths')}/></label>
    </div></article>
    <article className={styles.card}><h2>Altas por mes</h2><p className={styles.help}>Cuántos negocios das de alta cada mes, por vertical y plan.</p>
     <div className={styles.matrix} role="group" aria-label="Altas por vertical y plan"><span/>{EARNINGS_PLANS.map(p=><b key={p} className={styles.colHead}>{PLAN_LABELS[p]}</b>)}
      {EARNINGS_VERTICALS.map(v=><Row key={v} label={VERTICAL_LABELS[v]}>{EARNINGS_PLANS.map(p=>{const id=`${v}:${p}` as CellId;return <Num key={id} label={`Altas ${cellLabel({id})}`} value={state.cells[id].altas} onChange={value=>setCell(id,'altas',value)} invalid={invalid(`cells.${id}.altas`)}/>;})}</Row>)}
     </div>
     <details className={styles.advanced}><summary>Avanzado: abandonos y fichas completas</summary>
      <p className={styles.help}>Cuántos clientes de cada celda llegan a cada pago. Si lo dejás vacío, se toma el mismo número del paso anterior. Las fichas completas no pueden superar a los que hacen el pago 1.</p>
      <div className={styles.advancedGrid}>{CELL_IDS.map(id=>{return <fieldset key={id} className={styles.cell}><legend>{cellLabel({id})}</legend><div className={styles.cellFields}>
       {MILESTONES.map(([key,label])=><label key={key} className={styles.field}>{label}<Num label={`${label} ${cellLabel({id})}`} value={state.cells[id][key]} onChange={value=>setCell(id,key,value)} invalid={invalid(`cells.${id}.${key}`)}/></label>)}
       <label className={styles.field}>Fichas<Num label={`Fichas completas ${cellLabel({id})}`} value={state.cells[id].fichas} onChange={value=>setCell(id,'fichas',value)} invalid={invalid(`cells.${id}.fichas`)}/></label></div></fieldset>;})}</div>
     </details>
    </article>
    <article className={styles.card}><h2>Complementos y subas de plan</h2><p className={styles.help}>Por cada mes de venta. Solo cuentan si intervenís vos y queda documentado en el chat.</p>
     <h3>Complemento recurrente</h3><div className={styles.extras}>
      <label className={styles.field}>Cantidad<Num label="Complementos, cantidad" value={state.complement.qty} onChange={qty=>setState(s=>({...s,complement:{...s.complement,qty}}))} invalid={invalid('complement.qty')}/></label>
      <label className={styles.field}>Importe mensual<Num label="Complementos, importe mensual" prefix="$ " value={state.complement.monthlyAmount} onChange={monthlyAmount=>setState(s=>({...s,complement:{...s.complement,monthlyAmount}}))} invalid={invalid('complement.monthlyAmount')}/></label>
      <label className={styles.field}>Se cobra en el pago n.º<Num label="Complementos, número de pago" value={state.complement.paymentNumber} onChange={paymentNumber=>setState(s=>({...s,complement:{...s.complement,paymentNumber}}))} invalid={invalid('complement.paymentNumber')}/></label></div>
     <h3>Suba de plan</h3><div className={styles.extras}>
      <label className={styles.field}>Cantidad<Num label="Subas, cantidad" value={state.upgrade.qty} onChange={qty=>setState(s=>({...s,upgrade:{...s.upgrade,qty}}))} invalid={invalid('upgrade.qty')}/></label>
      <CrmNativeSelect label="Plan nuevo" value={state.upgrade.target} onChange={e=>setState(s=>({...s,upgrade:{...s.upgrade,target:e.currentTarget.value as CellId}}))} data={CELL_IDS.map(id=>({value:id,label:cellLabel({id})}))}/>
      <label className={styles.field}>Se cobra en el pago n.º<Num label="Subas, número de pago" value={state.upgrade.paymentNumber} onChange={paymentNumber=>setState(s=>({...s,upgrade:{...s.upgrade,paymentNumber}}))} invalid={invalid('upgrade.paymentNumber')}/></label></div>
    </article>
   </section>
   <section className={styles.results} aria-label="Resultado" aria-live="polite">
    {errorList.length>0&&<div className={styles.errors} role="alert"><strong>Revisá estos datos para ver el cálculo:</strong><ul>{errorList.map(([path,message])=><li key={path}><b>{fieldName(path)}:</b> {message}</li>)}</ul></div>}
    {errorList.length===0&&<>
     <article className={styles.card}><span className={styles.totalLabel}>Total estimado del período</span><strong className={styles.total}>{formatArs({amount:result.total})}</strong>
      {result.total>0&&<ul className={styles.rows}>{CONCEPTS.filter(c=>result.totals[c]>0).map(c=><li key={c}><span>{CONCEPT_LABELS[c]}</span><b>{formatArs({amount:result.totals[c]})}</b></li>)}</ul>}
      {!hasData&&<CrmEmptyState>Cargá tus altas por mes o elegí un ejemplo para ver el cálculo.</CrmEmptyState>}
     </article>
     {result.calendar.length>0&&<article className={styles.card}><h2>Calendario de cobros</h2><p className={styles.help}>Solo aparecen los meses con ingresos. Tocá un mes para ver de dónde sale.</p>
      <div className={styles.months}>{result.calendar.map(m=><details key={m.key} className={styles.month}><summary><span>{m.label}</span><b>{formatArs({amount:m.total})}</b></summary>
       <ul className={styles.rows}>{m.items.map((item,i)=><li key={i}><span>{CONCEPT_LABELS[item.concept]} <small>· tanda de {monthLabel({index:Number(item.batch.slice(0,4))*12+Number(item.batch.slice(5))-1})}</small></span><b>{formatArs({amount:item.amount})}</b></li>)}</ul></details>)}</div></article>}
     {result.batches.length>0&&hasData&&<article className={styles.card}><h2>Bono por cantidad, por tanda</h2><p className={styles.help}>Cuenta los clientes de cada mes de alta que llegan al pago 3.</p>
      <ul className={styles.rows}>{result.batches.map(b=><li key={b.key}><span>Tanda de {b.label}: {b.clientsAtPayment3} {b.clientsAtPayment3===1?'cliente llega':'clientes llegan'} al pago 3{b.tierClients?` · tramo de ${b.tierClients}`:' · sin tramo todavía'}{b.nextTier&&<small> · te {b.nextTier.missing===1?'falta 1 cliente':`faltan ${b.nextTier.missing} clientes`} para el tramo de {b.nextTier.clients}</small>}</span><b>{formatArs({amount:b.bonus})}</b></li>)}</ul></article>}
    </>}
    <p className={styles.notice}><Info size={16} aria-hidden="true"/><span>Los montos y las fechas son estimados: dependen de los pagos efectivos de tus clientes y de cuándo se acrediten. Tarifas consultadas el {FEES_CHECKED_ON}. <Link to="/earnings/guide">Ver cómo funcionan las ganancias</Link>.</span></p>
   </section>
  </div>
 </main>;
}
function Row({label,children}:{label:string;children:ReactNode}){return <><span className={styles.rowHead}>{label}</span>{children}</>;}
