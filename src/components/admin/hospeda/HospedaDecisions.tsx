import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../../Button';
import { Badge } from '../../Badge';
import { CrmEmptyState } from '../../ui/CrmEmptyState';
import { QueryErrorNotice } from '../../QueryErrorNotice';
import { useGuardedMutation } from '../../../helpers/useGuardedMutation';
import { formatDay } from '../../../helpers/crmDates';
import { hospedaVerticalLabel } from '../../../helpers/hospedaLinkRules';
import { HOSPEDA_PENDING_QUERY_KEY } from '../../../endpoints/admin_hospeda_links.schema';
import { HOSPEDA_EARNINGS_QUERY_KEY } from '../../../endpoints/admin_hospeda_earnings.schema';
import { HOSPEDA_DECISIONS_QUERY_KEY, decideHospedaDecision, getHospedaDecisions, type HospedaDecisionItem } from '../../../endpoints/admin_hospeda_decisions.schema';
import styles from './HospedaLinks.module.css';

const BUSY = 'Guardando la decisión anterior…';
/** Spanish answer of a stored decision. */
const answerText = (item: HospedaDecisionItem) => item.kind === 'refund' ? (item.decision ? 'Se descuenta al vendedor' : 'No se descuenta')
  : item.kind === 'return' ? (item.decision ? 'Venta nueva del vendedor' : 'No la provocó el vendedor')
  : (item.decision ? 'Lo provocó el vendedor' : 'No lo provocó el vendedor');

/** One case: business, seller, what happened and the yes / no question. A decided case can be changed unless it is closed (P15). */
function DecisionCard({ item, busy, onDecide }: { item: HospedaDecisionItem; busy: boolean; onDecide: (decision: boolean) => void }) {
  return <li className={styles.panel}>
    <div className={styles.section}>
      <h3>{item.detail}</h3>
      <p className={styles.meta}>{[item.account ? `${item.account.code} · ${item.account.name}` : 'Sin negocio', hospedaVerticalLabel({ vertical: item.vertical }), item.seller ? `Vendedor: ${item.seller.name}` : null, formatDay(item.occurredAt)].filter(Boolean).join(' · ')}</p>
      {item.account && <Link to={`/accounts/${item.account.id}`}>Ver el negocio</Link>}
      {item.decision !== null && <p className={styles.meta}><Badge variant={item.decision ? 'warning' : 'secondary'}>{answerText(item)}</Badge>{item.decidedByName ? ` · decidió ${item.decidedByName}` : ''}{item.decidedAt ? ` el ${formatDay(item.decidedAt)}` : ''}</p>}
      {item.closedReason && <p className={styles.meta}><Badge variant="secondary">{item.closedReason}</Badge> Ya no se puede cambiar.</p>}
    </div>
    {!item.closedReason && <div className={styles.actions}>
      <span className={styles.meta}>{item.question}</span>
      <Button size="sm" variant={item.decision === true ? 'primary' : 'outline'} disabled={busy || item.decision === true} disabledReason={busy ? BUSY : 'Ya está decidido así'} onClick={() => onDecide(true)}>Sí</Button>
      <Button size="sm" variant={item.decision === false ? 'primary' : 'outline'} disabled={busy || item.decision === false} disabledReason={busy ? BUSY : 'Ya está decidido así'} onClick={() => onDecide(false)}>No</Button>
    </div>}
  </li>;
}

/**
 * «Para decidir» of «Clientes de Hospeda» (spec 113 phase 2a): refunds of payments that generated earnings («¿Descontar al vendedor?»)
 * complements / upgrades of attributed clients («¿Lo provocó el vendedor?») and returns after cancelling («¿La vuelta la provocó el vendedor?»).
 * Every decision recalculates the seller's earnings.
 */
export function HospedaDecisions() {
  const qc = useQueryClient();
  const [showDecided, setShowDecided] = React.useState(false);
  const list = useQuery({ queryKey: HOSPEDA_DECISIONS_QUERY_KEY, queryFn: ({ signal }) => getHospedaDecisions({ signal }) });
  const mutation = useGuardedMutation({
    mutationFn: ({ id, decision }: { id: string; decision: boolean }) => decideHospedaDecision(id, { decision }),
    onSuccess: async result => {
      toast.success(`Decisión guardada: ${answerText(result.item).toLowerCase()}.${result.inserted ? ' Se recalcularon las ganancias del vendedor.' : ''}`);
      await Promise.all([qc.invalidateQueries({ queryKey: HOSPEDA_DECISIONS_QUERY_KEY }), qc.invalidateQueries({ queryKey: HOSPEDA_PENDING_QUERY_KEY }), qc.invalidateQueries({ queryKey: HOSPEDA_EARNINGS_QUERY_KEY })]);
    },
  });
  if (list.error && !list.data) return <QueryErrorNotice error={list.error} onRetry={list.refetch} busy={list.isFetching}/>;
  if (!list.data) return <p className={styles.meta} role="status">Cargando lo que falta decidir…</p>;
  const { pending, decided } = list.data;
  const card = (item: HospedaDecisionItem) => <DecisionCard key={item.id} item={item} busy={mutation.isPending} onDecide={decision => mutation.mutate({ id: item.id, decision })}/>;
  return <div className={styles.section}>
    {mutation.error && <p className={styles.error} role="alert">{mutation.error.message}</p>}
    {pending.length ? <ul className={styles.list} aria-label="Casos para decidir">{pending.map(card)}</ul>
      : <CrmEmptyState><p>No hay nada para decidir. Cuando un cliente de un vendedor tenga una devolución, un complemento, una suba o vuelva después de darse de baja, aparece acá.</p></CrmEmptyState>}
    {decided.length > 0 && <div className={styles.tools}><Button size="sm" variant="ghost" onClick={() => setShowDecided(v => !v)}>{showDecided ? 'Ocultar los decididos' : `Ver los decididos (${decided.length})`}</Button></div>}
    {showDecided && <ul className={styles.list} aria-label="Casos decididos">{decided.map(card)}</ul>}
  </div>;
}
