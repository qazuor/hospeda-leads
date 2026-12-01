import {Link} from 'react-router-dom';
import {Calculator,Info} from 'lucide-react';
import {Button} from '../components/Button';
import {CONTINUITY_PAYMENT,EARNINGS_PLANS,EARNINGS_PRICES,EARNINGS_RATES,EARNINGS_VERTICALS,FEES_CHECKED_ON,PLAN_LABELS,QUANTITY_PAYMENT,QUANTITY_TIERS,TRIAL_DAYS,VERTICAL_LABELS,DEFAULT_COMPLEMENT_AMOUNT,DEFAULT_COMPLEMENT_PAYMENT,DEFAULT_UPGRADE_PAYMENT} from '../helpers/earningsPolicy';
import {formatArs} from '../helpers/earningsSimulator';
import layout from '../components/ui/CrmLayout.module.css';
import styles from './earnings-guide.module.css';

const ars=(amount:number)=>formatArs({amount});
const basic=EARNINGS_PRICES.lodging.basic,half=Math.trunc(basic*EARNINGS_RATES.payment1Percent/100),continuity=Math.trunc(basic*EARNINGS_RATES.continuityPercent/100);
const upgrade=EARNINGS_PRICES.lodging.professional;
const TIMELINE=[['Alta','Empieza la prueba gratis'],['Pago 1',`Cobrás el ${EARNINGS_RATES.payment1Percent}% de la venta inicial`],['Pago 2',`Cobrás el otro ${EARNINGS_RATES.payment2Percent}%`],[`Pago ${QUANTITY_PAYMENT}`,'Se liquida el bono por cantidad de la tanda'],[`Pago ${CONTINUITY_PAYMENT}`,`Cobrás el ${EARNINGS_RATES.continuityPercent}% de continuidad`]] as const;

/** Explains the commission rules with examples built from the policy constants. */
export default function EarningsGuidePage(){
 return <main className={styles.shell}>
  <header className={layout.pageHeading}><div><span className={layout.eyebrow}>HERRAMIENTAS</span><h1>Cómo funcionan las ganancias</h1><p>Qué cobrás por cada venta y cuándo. La comisión sigue los pagos efectivos de tus clientes.</p></div><div className={layout.pageHeaderActions}><Button size="sm" asChild><Link to="/earnings/simulator"><Calculator size={16}/> Probá el simulador</Link></Button></div></header>
  <div className={styles.content}>
   <article className={styles.card}><h2>La línea de tiempo de un cliente</h2><p>Cada negocio tiene {TRIAL_DAYS} días gratis al empezar. La prueba no cuenta como pago: el pago 1 es el primero que hace después. El pago n de un cliente dado de alta en un mes cae, de forma estimada, n meses después.</p>
    <ol className={styles.timeline}>{TIMELINE.map(([title,text])=><li key={title}><b>{title}</b><span>{text}</span></li>)}</ol></article>
   <article className={styles.card}><h2>Planes y tarifas mensuales</h2><div className={styles.tableWrap}><table><thead><tr><th>Vertical</th>{EARNINGS_PLANS.map(p=><th key={p}>{PLAN_LABELS[p]}</th>)}</tr></thead><tbody>{EARNINGS_VERTICALS.map(v=><tr key={v}><th scope="row">{VERTICAL_LABELS[v]}</th>{EARNINGS_PLANS.map(p=><td key={p}>{ars(EARNINGS_PRICES[v][p])}</td>)}</tr>)}</tbody></table></div><p className={styles.small}>Tarifas consultadas el {FEES_CHECKED_ON}.</p></article>
   <article className={styles.card}><h2>Venta inicial</h2><p>Es el 100% de una mensualidad, en dos partes: {EARNINGS_RATES.payment1Percent}% con el pago 1 y {EARNINGS_RATES.payment2Percent}% con el pago 2. Cobrás cada parte por los clientes que efectivamente hacen ese pago.</p><p className={styles.example}>Ejemplo: un {PLAN_LABELS.basic} de {VERTICAL_LABELS.lodging} paga {ars(basic)} por mes, así que genera {ars(half)} con el pago 1 y {ars(half)} con el pago 2.</p></article>
   <article className={styles.card}><h2>Bono por continuidad</h2><p>Una sola vez, el {EARNINGS_RATES.continuityPercent}% de la mensualidad de los clientes que llegan al pago {CONTINUITY_PAYMENT}. Los {TRIAL_DAYS} días gratis no cuentan.</p><p className={styles.example}>Ejemplo: si el cliente paga {ars(basic)} por el {PLAN_LABELS.basic} de {VERTICAL_LABELS.lodging}, el bono es de {ars(continuity)}.</p></article>
   <article className={styles.card}><h2>Bono por cantidad</h2><p>Se mide por mes de alta, o sea por tanda. Cuenta los clientes de esa tanda que llegan al pago {QUANTITY_PAYMENT}. Cobrás una sola vez, por el tramo más alto que cumplas, en el mes del pago {QUANTITY_PAYMENT}. Cada tanda se evalúa por separado.</p>
    <div className={styles.tableWrap}><table><thead><tr><th>Clientes en el pago {QUANTITY_PAYMENT}</th><th>Bono</th></tr></thead><tbody>{QUANTITY_TIERS.map(t=><tr key={t.clients}><td>{t.clients} o más</td><td>{ars(t.bonus)}</td></tr>)}</tbody></table></div></article>
   <article className={styles.card}><h2>Ficha completa, complemento y suba de plan</h2><p>Estos tres conceptos requieren que intervengas vos y que quede documentado en el chat con el cliente. Las compras o mejoras que el cliente hace solo desde la web no cuentan.</p>
    <ul className={styles.list}>
     <li><b>Ficha completa.</b> Si al cliente se le complica cargar su ficha y vos la armás completa, cobrás una mensualidad de su plan junto con el pago 1. Si el cliente nunca hace el pago 1, no cobrás nada, ficha incluida.</li>
     <li><b>Complemento recurrente.</b> Cobrás una mensualidad del complemento, una sola vez por cada uno que vendas. En los ejemplos, el complemento cuesta {ars(DEFAULT_COMPLEMENT_AMOUNT)} por mes y se cobra con el pago {DEFAULT_COMPLEMENT_PAYMENT} del plan.</li>
     <li><b>Suba de plan.</b> Cobrás una mensualidad del plan nuevo. Ejemplo: de Básico a Profesional de {VERTICAL_LABELS.lodging} son {ars(upgrade)}, con el pago {DEFAULT_UPGRADE_PAYMENT} del cliente.</li>
    </ul></article>
   <article className={styles.card}><h2>Qué tener en cuenta</h2><ul className={styles.list}>
    <li>Los extras solo pueden venderse a clientes que siguen activos: no podés tener más complementos o subas que clientes de la tanda al llegar a ese pago.</li>
    <li>Si vendés varios meses seguidos, cada mes funciona como una tanda propia con el mismo ritmo, y los cobros se suman por mes calendario.</li>
    <li>El simulador usa siempre el precio original del plan para el bono por continuidad, aunque el cliente haya subido de plan antes.</li></ul>
    <p className={styles.notice}><Info size={16} aria-hidden="true"/><span>Los montos y las fechas son estimados. Lo que cobres depende de los planes y extras que vendas, de cuántos clientes paguen de verdad y de cuándo se acrediten los pagos.</span></p>
    <div className={styles.cta}><Button asChild><Link to="/earnings/simulator"><Calculator size={16}/> Armar mi escenario en el simulador</Link></Button></div></article>
  </div>
 </main>;
}
