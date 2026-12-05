import type { ReactNode } from 'react';
import { Badge } from '../Badge';
import { formatDate } from '../../helpers/crmDates';
import { pesos } from '../../helpers/earningsView';
import type { SellerPayout } from '../../endpoints/admin_payouts.schema';
import styles from './EarningsRows.module.css';

/**
 * Payouts to a seller (spec 113 §Liquidación): date, amount, note. A voided payout stays listed, crossed out and marked «Anulado» with
 * its reason, and does not count in the balance. `action` renders an extra cell per row (the admin «Anular»).
 */
export function PayoutsTable({ payouts, label, action }: { payouts: readonly SellerPayout[]; label: string; action?: (payout: SellerPayout) => ReactNode }) {
  return <div className={styles.wrap}><table className={styles.table} aria-label={label}>
    <thead><tr><th scope="col">Fecha</th><th scope="col">Nota</th><th scope="col" className={styles.amount}>Monto</th>{action && <th scope="col">Acciones</th>}</tr></thead>
    <tbody>{payouts.map(payout => <tr key={payout.id}>
      <td>{formatDate(payout.paidOn)}</td>
      <td>{payout.note ?? ''}{payout.voidedAt && <><Badge variant="secondary">Anulado</Badge>{payout.voidReason ? ` ${payout.voidReason}` : ''}</>}</td>
      <td className={styles.amount}>{payout.voidedAt ? <s>{pesos({ amount: payout.amount })}</s> : pesos({ amount: payout.amount })}</td>
      {action && <td>{payout.voidedAt ? null : action(payout)}</td>}
    </tr>)}</tbody>
  </table></div>;
}
