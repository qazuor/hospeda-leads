import {useQuery} from '@tanstack/react-query';
import {Info} from 'lucide-react';
import {EarningsTabs} from '../components/earnings/EarningsTabs';
import {EarningsRows} from '../components/earnings/EarningsRows';
import {PayoutsTable} from '../components/earnings/PayoutsTable';
import {CrmEmptyState} from '../components/ui/CrmEmptyState';
import {QueryErrorNotice} from '../components/QueryErrorNotice';
import {getMyEarnings,type MineOutput} from '../endpoints/earnings_mine.schema';
import {addMonths} from '../helpers/earningsReal';
import {batchText,pesos,yearMonthLabel} from '../helpers/earningsView';
import {BALANCE_RULE} from '../helpers/earningsBalance';
import styles from './earnings-mine.module.css';

/** Query key of «Mis ganancias». */
export const MY_EARNINGS_QUERY_KEY=['earnings-mine'] as const;
const DESCRIPTION='Lo que ganaste por tus clientes de Hospeda, mes por mes. Se calcula con los pagos reales de cada cliente.';

/** Total of a month, 0 when it has no rows. */
const totalOf=(data:MineOutput,month:string)=>data.months.find(m=>m.month===month)?.total??0;

/** «Mis ganancias» (spec 113) at `/earnings/mine`: the signed-in user's own ledger by month, with the quantity bonus progress. */
export default function EarningsMinePage(){
 const mine=useQuery({queryKey:MY_EARNINGS_QUERY_KEY,queryFn:({signal})=>getMyEarnings({},{signal})});
 const data=mine.data;
 return <main className={styles.shell}>
  <EarningsTabs description={DESCRIPTION}/>
  <div className={styles.content}>
   {mine.error&&!data?<QueryErrorNotice error={mine.error} onRetry={mine.refetch} busy={mine.isFetching}/>
    :!data?<p className={styles.muted} role="status">Cargando tus ganancias…</p>
    :!data.enabled?<CrmEmptyState><p>Las ganancias reales todavía no están activadas. Mientras tanto, usá el simulador para estimar cuánto podés ganar.</p></CrmEmptyState>
    :<>
     <section className={styles.summary} aria-label="Resumen">
      <article className={styles.card}><span className={styles.label}>Ganado este mes</span><b className={styles.total}>{pesos({amount:totalOf(data,data.currentMonth)})}</b><small>{yearMonthLabel({month:data.currentMonth})}</small></article>
      <article className={styles.card}><span className={styles.label}>Ganado el mes pasado</span><b className={styles.total}>{pesos({amount:totalOf(data,addMonths({month:data.currentMonth,months:-1}))})}</b><small>{yearMonthLabel({month:addMonths({month:data.currentMonth,months:-1})})}</small></article>
      <article className={styles.card}><span className={styles.label}>Saldo a cobrar</span><b className={styles.total}>{pesos({amount:data.balance.balance})}</b><small>Ganado {pesos({amount:data.balance.earned})} · cobrado {pesos({amount:data.balance.paid})}. Incluye lo ganado hasta este mes.</small></article>
     </section>
     <article className={styles.card}><h2>Pagos recibidos</h2>
      {data.payouts.length?<PayoutsTable payouts={data.payouts} label="Pagos recibidos"/>:<p className={styles.muted}>Todavía no hay pagos anotados.</p>}
      <p className={styles.muted}>{BALANCE_RULE}</p></article>
     {data.batches.length>0&&<article className={styles.card}><h2>Bono por cantidad</h2>
      <ul className={styles.list}>{data.batches.map(b=><li key={b.batchMonth}>{batchText({batch:b})}</li>)}</ul>
      <p className={styles.muted}>Cada cliente cuenta en la tanda del mes de su primer pago, aunque después deje de pagar.</p></article>}
     {data.months.length?data.months.map(m=><article key={m.month} className={styles.card}>
      <header className={styles.monthHead}><h2>{yearMonthLabel({month:m.month})}{m.month>data.currentMonth?' · próximo':''}</h2><b>{pesos({amount:m.total})}</b></header>
      {m.month>data.currentMonth&&<p className={styles.muted}>Ya está ganado por pagos hechos; se cuenta en este mes (por ejemplo, el segundo tramo de un plan anual).</p>}
      <EarningsRows rows={m.rows} label={`Ganancias de ${yearMonthLabel({month:m.month})}`}/>
     </article>):<CrmEmptyState><p>Todavía no tenés ganancias en estos meses. Aparecen cuando un cliente que vendiste hace su primer pago en Hospeda y el admin confirma la venta.</p></CrmEmptyState>}
     <p className={styles.notice}><Info size={16} aria-hidden="true"/><span>Una corrección (por ejemplo, una venta que pasó a otro vendedor o una devolución) aparece como un renglón nuevo en el mes en que se hizo; los meses anteriores no cambian.</span></p>
    </>}
  </div>
 </main>;
}
