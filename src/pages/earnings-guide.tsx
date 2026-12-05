import {Link} from 'react-router-dom';
import {Calculator,Info} from 'lucide-react';
import {EarningsTabs} from '../components/earnings/EarningsTabs';
import {Button} from '../components/Button';
import {CONTINUITY_PAYMENT,EARNINGS_RATES,QUANTITY_PAYMENT,QUANTITY_TIERS,DEFAULT_COMPLEMENT_AMOUNT,DEFAULT_COMPLEMENT_PAYMENT,DEFAULT_UPGRADE_PAYMENT,QUANTITY_BONUS_RULE} from '../helpers/earningsPolicy';
import {formatArs,percent,secondHalf} from '../helpers/earningsSimulator';
import {useEarningsCatalog} from '../components/earnings/useEarningsCatalog';
import {addonPriceText,catalogPlanColumns,catalogTrialDays,type EarningsCatalog} from '../helpers/earningsCatalog';
import styles from './earnings-guide.module.css';

const ars=(amount:number)=>formatArs({amount});

/** Example of the rules: the first plan (by rank) of the first vertical, and its second plan for the upgrade. */
const examplePlans=({catalog}:{catalog:EarningsCatalog})=>{
 const vertical=catalog.verticals[0],plan=vertical?.plans[0];
 return vertical&&plan?{vertical,plan,next:vertical.plans[1]??null}:null;
};

const TIMELINE=[['Alta','Empieza la prueba gratis'],['Pago 1',`Cobrás el ${EARNINGS_RATES.payment1Percent}% de la venta inicial`],['Pago 2',`Cobrás el otro ${EARNINGS_RATES.payment2Percent}%`],[`Pago ${QUANTITY_PAYMENT}`,'Se liquida el bono por cantidad de la tanda'],[`Pago ${CONTINUITY_PAYMENT}`,`Cobrás el ${EARNINGS_RATES.continuityPercent}% de continuidad`]] as const;

/** «Cómo funciona» of Ganancias (spec 110, spec 111 D19): the commission rules with examples built from the policy constants and the catalog (spec 113 P7). */
export default function EarningsGuidePage(){
 const {catalog,notice}=useEarningsCatalog();
 return <main className={styles.shell}>
  <EarningsTabs description="Qué cobrás por cada venta y cuándo. La comisión sigue los pagos efectivos de tus clientes."/>
  {catalog?<Guide catalog={catalog} notice={notice}/>:<p className={styles.small} role="status">Cargando planes y precios…</p>}
 </main>;
}

function Guide({catalog,notice}:{catalog:EarningsCatalog;notice:string|null}){
 const columns=catalogPlanColumns({catalog}),trialDays=catalogTrialDays({catalog}),example=examplePlans({catalog}),recurringAddons=catalog.addons.filter(a=>a.recurring);
 const price=example?.plan.monthlyPrice??0,half=percent(price,EARNINGS_RATES.payment1Percent),secondPart=secondHalf(price),continuity=percent(price,EARNINGS_RATES.continuityPercent);
 const exampleName=example?`${example.plan.name} de ${example.vertical.label}`:'';
 return <div className={styles.content}>
   <article className={styles.card}><h2>La línea de tiempo de un cliente</h2><p>Cada negocio tiene {trialDays} días gratis al empezar. La prueba no cuenta como pago: el pago 1 es el primero que hace después. El pago n de un cliente dado de alta en un mes cae, de forma estimada, n meses después.</p>
    <ol className={styles.timeline}>{TIMELINE.map(([title,text])=><li key={title}><b>{title}</b><span>{text}</span></li>)}</ol></article>
   <article className={styles.card}><h2>Planes y tarifas mensuales</h2><div className={styles.tableWrap}><table><thead><tr><th>Vertical</th>{columns.map(c=><th key={c.position}>{c.name}</th>)}</tr></thead><tbody>{catalog.verticals.map(v=><tr key={v.vertical}><th scope="row">{v.label}</th>{columns.map(c=>{const plan=v.plans[c.position];return <td key={c.position}>{plan?(plan.name===c.name?ars(plan.monthlyPrice):`${plan.name} · ${ars(plan.monthlyPrice)}`):'—'}</td>;})}</tr>)}</tbody></table></div>
    {recurringAddons.length>0&&<p className={styles.small}>Complementos: {recurringAddons.map(a=>`${a.name} ${addonPriceText({addon:a,format:ars})}`).join(' · ')}.</p>}
    <p className={styles.small}>{notice??'Precios vigentes de Hospeda.'}</p></article>
   <article className={styles.card}><h2>Venta inicial</h2><p>Es el 100% de una mensualidad, en dos partes: {EARNINGS_RATES.payment1Percent}% con el pago 1 y {EARNINGS_RATES.payment2Percent}% con el pago 2. Cobrás cada parte por los clientes que efectivamente hacen ese pago.</p>{example&&<p className={styles.example}>Ejemplo: un {exampleName} paga {ars(price)} por mes, así que genera {ars(half)} con el pago 1 y {ars(secondPart)} con el pago 2.</p>}</article>
   <article className={styles.card}><h2>Bono por continuidad</h2><p>Una sola vez, el {EARNINGS_RATES.continuityPercent}% de la mensualidad de los clientes que llegan al pago {CONTINUITY_PAYMENT}. Los {trialDays} días gratis no cuentan.</p>{example&&<p className={styles.example}>Ejemplo: si el cliente paga {ars(price)} por el {exampleName}, el bono es de {ars(continuity)}.</p>}</article>
   <article className={styles.card}><h2>Bono por cantidad</h2><p>Se mide por mes de alta, o sea por tanda. Cuenta los clientes de esa tanda que hacen el pago 1, aunque después dejen de pagar. Cobrás una sola vez, por el tramo más alto que cumplas, en el mes del pago {QUANTITY_PAYMENT}. Cada tanda se evalúa por separado.</p><p><b>{QUANTITY_BONUS_RULE}</b></p>
    <div className={styles.tableWrap}><table><thead><tr><th>Clientes de la tanda (pago 1)</th><th>Bono</th></tr></thead><tbody>{QUANTITY_TIERS.map(t=><tr key={t.clients}><td>{t.clients} o más</td><td>{ars(t.bonus)}</td></tr>)}</tbody></table></div></article>
   <article className={styles.card}><h2>Ficha completa, complemento y suba de plan</h2><p>Estos tres conceptos requieren que intervengas vos y que quede documentado en el chat con el cliente. Las compras o mejoras que el cliente hace solo desde la web no cuentan.</p>
    <ul className={styles.list}>
     <li><b>Ficha completa.</b> Si al cliente se le complica cargar su ficha y vos la armás completa, cobrás una mensualidad de su plan junto con el pago 1. Si el cliente nunca hace el pago 1, no cobrás nada, ficha incluida.</li>
     <li><b>Complemento recurrente.</b> Cobrás una mensualidad del complemento, una sola vez por cada uno que vendas. En los ejemplos, el complemento cuesta {ars(DEFAULT_COMPLEMENT_AMOUNT)} por mes y se cobra con el pago {DEFAULT_COMPLEMENT_PAYMENT} del plan.</li>
     <li><b>Suba de plan.</b> Cobrás una mensualidad del plan nuevo.{example?.next&&<> Ejemplo: de {example.plan.name} a {example.next.name} de {example.vertical.label} son {ars(example.next.monthlyPrice)}, con el pago {DEFAULT_UPGRADE_PAYMENT} del cliente.</>}</li>
    </ul></article>
   <article className={styles.card}><h2>Qué tener en cuenta</h2><ul className={styles.list}>
    <li>Los extras solo pueden venderse a clientes que siguen activos: no podés tener más complementos o subas que clientes de la tanda al llegar a ese pago.</li>
    <li>Si vendés varios meses seguidos, cada mes funciona como una tanda propia con el mismo ritmo, y los cobros se suman por mes calendario.</li>
    <li>El simulador usa siempre el precio original del plan para el bono por continuidad, aunque el cliente haya subido de plan antes.</li></ul>
    <p className={styles.notice}><Info size={16} aria-hidden="true"/><span>Los montos y las fechas son estimados. Lo que cobres depende de los planes y extras que vendas, de cuántos clientes paguen de verdad y de cuándo se acrediten los pagos.</span></p>
    <div className={styles.cta}><Button asChild><Link to="/earnings/simulator"><Calculator size={16}/> Armar mi escenario en el simulador</Link></Button></div></article>
  </div>;
}
