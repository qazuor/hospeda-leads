import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../../Button';
import { useGuardedMutation } from '../../../helpers/useGuardedMutation';
import { Input } from '../../Input';
import { CrmEmptyState } from '../../ui/CrmEmptyState';
import { QueryErrorNotice } from '../../QueryErrorNotice';
import { EarningsRows } from '../../earnings/EarningsRows';
import { argentinaMonth } from '../../../helpers/earningsReal';
import { pesos, yearMonthLabel } from '../../../helpers/earningsView';
import { HOSPEDA_EARNINGS_QUERY_KEY, getAdminEarnings, recalculateEarnings } from '../../../endpoints/admin_hospeda_earnings.schema';
import styles from './HospedaLinks.module.css';

/** «Ganancias» of «Clientes de Hospeda» (spec 113 phase 2a): what each seller earned in a month, with the rows behind each total. */
export function HospedaEarnings() {
  const [month, setMonth] = React.useState(() => argentinaMonth(new Date()));
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const summary = useQuery({ queryKey: [...HOSPEDA_EARNINGS_QUERY_KEY, month], queryFn: ({ signal }) => getAdminEarnings({ month }, { signal }), enabled: valid, placeholderData: previous => previous });
  const data = summary.data;
  const qc = useQueryClient();
  const recalc = useGuardedMutation({
    mutationFn: recalculateEarnings,
    onSuccess: async result => {
      toast.success(result.inserted ? `Ganancias recalculadas: ${result.inserted} ${result.inserted === 1 ? 'renglón nuevo' : 'renglones nuevos'}.` : 'Ganancias recalculadas: no había nada para corregir.');
      await qc.invalidateQueries({ queryKey: HOSPEDA_EARNINGS_QUERY_KEY });
    },
  });
  return <div className={styles.section}>
    <div className={styles.tools}>
      <label>Mes<Input type="month" value={month} onChange={event => setMonth(event.target.value)}/></label>
      <Button variant="outline" disabled={recalc.isPending} onClick={() => recalc.mutate()}>{recalc.isPending ? 'Recalculando…' : 'Recalcular ganancias'}</Button>
    </div>
    <p className={styles.meta}>Recalcular compara todo con los pagos de Hospeda y agrega solo lo que falta corregir; los meses pasados no cambian.</p>
    {recalc.error && <p className={styles.error} role="alert">{recalc.error.message}</p>}
    {summary.error && !data ? <QueryErrorNotice error={summary.error} onRetry={summary.refetch} busy={summary.isFetching}/>
      : !data ? <p className={styles.meta} role="status">Cargando las ganancias…</p>
      : <>
        {!data.enabled && <p className={styles.warn}>Las ganancias reales no están activadas (falta la fecha de corte <code>HOSPEDA_EARNINGS_START_DATE</code>): no se generan renglones nuevos.</p>}
        <p className={styles.meta}>Total de {yearMonthLabel({ month: data.month })}: <b>{pesos({ amount: data.total })}</b></p>
        {data.sellers.length ? <ul className={styles.list} aria-label="Ganancias por vendedor">{data.sellers.map(seller => <li key={seller.email} className={styles.panel}>
          <details>
            <summary><b>{seller.name}</b> · {pesos({ amount: seller.total })}</summary>
            <EarningsRows rows={seller.rows} label={`Ganancias de ${seller.name} en ${yearMonthLabel({ month: data.month })}`}/>
          </details>
        </li>)}</ul> : <CrmEmptyState><p>Nadie tiene ganancias en {yearMonthLabel({ month: data.month })}.</p></CrmEmptyState>}
      </>}
  </div>;
}
