import { Link } from 'react-router-dom';
import { Badge } from '../Badge';
import { pesos, rowConcept, rowSubject } from '../../helpers/earningsView';
import type { EarningsRow } from '../../endpoints/earnings_mine.schema';
import styles from './EarningsRows.module.css';

/** Rows of one month (spec 113): concept, business or batch, amount; retroactive and negative rows are marked. Links go to the business. */
export function EarningsRows({ rows, label }: { rows: readonly EarningsRow[]; label: string }) {
  return <div className={styles.wrap}><table className={styles.table} aria-label={label}>
    <thead><tr><th scope="col">Concepto</th><th scope="col">Cliente</th><th scope="col" className={styles.amount}>Monto</th></tr></thead>
    <tbody>{rows.map((row, i) => <tr key={`${row.concept}:${row.account?.id ?? row.batchMonth ?? i}:${row.retroactive}:${i}`}>
      <td>{rowConcept({ row })}{row.retroactive && <> <Badge variant="secondary" title="Se generó tarde (vínculo confirmado después del pago o una corrección): cae en este mes.">Retroactivo</Badge></>}</td>
      <td>{row.account ? <Link to={`/accounts/${row.account.id}`}>{rowSubject({ row })}</Link> : rowSubject({ row })}</td>
      <td className={`${styles.amount} ${row.amount < 0 ? styles.negative : ''}`}>{pesos({ amount: row.amount })}</td>
    </tr>)}</tbody>
  </table></div>;
}
