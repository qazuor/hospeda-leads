import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../Button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../Dialog';
import { Input } from '../../Input';
import { Textarea } from '../../Textarea';
import { CrmNativeSelect } from '../../ui/CrmNativeSelect';
import { CrmEmptyState } from '../../ui/CrmEmptyState';
import { QueryErrorNotice } from '../../QueryErrorNotice';
import { PayoutsTable } from '../../earnings/PayoutsTable';
import { useGuardedMutation } from '../../../helpers/useGuardedMutation';
import { crmSuccess } from '../../../helpers/crmFeedback';
import { BALANCE_RULE } from '../../../helpers/earningsBalance';
import { pesos, yearMonthLabel } from '../../../helpers/earningsView';
import { localDay } from '../../../helpers/workDates';
import { CrmApiError } from '../../../helpers/apiClient';
import { ADMIN_PAYOUTS_QUERY_KEY, PAYOUTS_FROM, getAdminPayouts, payoutInput, recordPayout, voidPayout, type PayoutSellerSummary, type SellerPayout } from '../../../endpoints/admin_payouts.schema';
import styles from './HospedaLinks.module.css';

const BUSY = 'La operación está en curso. Esperá a que termine.';

/**
 * «Pagos a vendedores» of «Clientes de Hospeda → Ganancias» (spec 113 §Liquidación): per seller, what she earned by month, the payouts
 * and the balance (earned up to this month − paid). «Anotar pago» and «Anular» (with a reason); a payout is never deleted.
 */
export function HospedaPayouts() {
  const summary = useQuery({ queryKey: ADMIN_PAYOUTS_QUERY_KEY, queryFn: ({ signal }) => getAdminPayouts({ signal }) });
  const [recording, setRecording] = React.useState<string | null>(null);
  const [voiding, setVoiding] = React.useState<SellerPayout | null>(null);
  const data = summary.data;
  const active = data?.sellers.filter(s => s.canRecord) ?? [];
  return <section className={styles.section} aria-label="Pagos a vendedores">
    <div className={styles.tools}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Pagos a vendedores</h2>
      <Button variant="outline" disabled={!active.length} disabledReason="No hay vendedores a quienes anotar pagos." onClick={() => setRecording('')}>Anotar pago</Button>
    </div>
    <p className={styles.meta}>Saldo = ganado − pagado. {BALANCE_RULE}</p>
    {summary.error && !data ? <QueryErrorNotice error={summary.error} onRetry={summary.refetch} busy={summary.isFetching}/>
      : !data ? <p className={styles.meta} role="status">Cargando los pagos…</p>
      : data.sellers.length ? <ul className={styles.list} aria-label="Saldo por vendedor">{data.sellers.map(seller => <li key={seller.email} className={styles.panel}>
        <SellerPayouts seller={seller} currentMonth={data.currentMonth} onRecord={() => setRecording(seller.email)} onVoid={setVoiding}/>
      </li>)}</ul>
      : <CrmEmptyState><p>Todavía no hay vendedores con ganancias o pagos.</p></CrmEmptyState>}
    {data && <RecordPayoutDialog open={recording !== null} sellers={active} initialSeller={recording ?? ''} onClose={() => setRecording(null)}/>}
    <VoidPayoutDialog payout={voiding} onClose={() => setVoiding(null)}/>
  </section>;
}

function SellerPayouts({ seller, currentMonth, onRecord, onVoid }: { seller: PayoutSellerSummary; currentMonth: string; onRecord: () => void; onVoid: (payout: SellerPayout) => void }) {
  return <details>
    <summary><b>{seller.name}</b>{!seller.active && ' (inactivo)'} · saldo {pesos({ amount: seller.balance.balance })}</summary>
    <div className={styles.section} style={{ marginTop: 10 }}>
      <dl className={styles.grid}>
        <div><dt>Ganado hasta {yearMonthLabel({ month: currentMonth })}</dt><dd>{pesos({ amount: seller.balance.earned })}</dd></div>
        <div><dt>Pagado</dt><dd>{pesos({ amount: seller.balance.paid })}</dd></div>
        <div><dt>Saldo a cobrar</dt><dd><b>{pesos({ amount: seller.balance.balance })}</b></dd></div>
      </dl>
      <h3>Ganado por mes</h3>
      {seller.months.length ? <ul className={styles.history}>{seller.months.map(m => <li key={m.month}><span>{yearMonthLabel({ month: m.month })}: {pesos({ amount: m.total })}{!m.counted && <small> · próximo, todavía no cuenta en el saldo</small>}</span></li>)}</ul>
        : <p className={styles.meta}>Sin ganancias todavía.</p>}
      <h3>Pagos anotados</h3>
      {seller.payouts.length ? <PayoutsTable payouts={seller.payouts} label={`Pagos a ${seller.name}`} action={payout => <Button size="sm" variant="ghost" onClick={() => onVoid(payout)}>Anular</Button>}/>
        : <p className={styles.meta}>Sin pagos anotados.</p>}
      {seller.canRecord && <div><Button size="sm" variant="outline" onClick={onRecord}>Anotar pago a {seller.name}</Button></div>}
    </div>
  </details>;
}

type Draft = { sellerEmail: string; paidOn: string; amount: string; note: string };

/** «Anotar pago»: seller, date (today by default), amount and note. Keeps what was typed on error; blocks a second submit. */
function RecordPayoutDialog({ open, sellers, initialSeller, onClose }: { open: boolean; sellers: readonly PayoutSellerSummary[]; initialSeller: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [draft, setDraft] = React.useState<Draft>({ sellerEmail: '', paidOn: localDay(), amount: '', note: '' });
  const mutation = useGuardedMutation({
    mutationFn: recordPayout,
    onSuccess: async ({ payout }) => {
      crmSuccess(`Pago de ${pesos({ amount: payout.amount })} anotado`);
      onClose();
      await qc.invalidateQueries({ queryKey: ADMIN_PAYOUTS_QUERY_KEY });
    },
  });
  const { reset } = mutation;
  React.useEffect(() => { if (open) { setDraft({ sellerEmail: initialSeller, paidOn: localDay(), amount: '', note: '' }); reset(); } }, [open, initialSeller, reset]);
  const parsed = payoutInput.safeParse({ sellerEmail: draft.sellerEmail, paidOn: draft.paidOn, amount: draft.amount === '' ? Number.NaN : Number(draft.amount), note: draft.note.trim() || undefined });
  const problem = parsed.success ? null : parsed.error.issues[0]?.message ?? 'Revisá los datos.';
  const set = (field: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setDraft(d => ({ ...d, [field]: event.target.value }));
  return <Dialog open={open} onOpenChange={value => { if (!value && !mutation.isPending) onClose(); }}><DialogContent>
    <DialogHeader><DialogTitle>Anotar pago</DialogTitle><DialogDescription>Lo que le pagaste a un vendedor. El vendedor recibe un aviso y lo ve en Mis ganancias.</DialogDescription></DialogHeader>
    <div className={styles.form}>
      <CrmNativeSelect label="Vendedor" value={draft.sellerEmail} disabled={mutation.isPending} onChange={set('sellerEmail')}
        data={[{ value: '', label: 'Elegí un vendedor' }, ...sellers.map(s => ({ value: s.email, label: `${s.name} · saldo ${pesos({ amount: s.balance.balance })}` }))]}/>
      <label>Fecha del pago<Input type="date" value={draft.paidOn} min={PAYOUTS_FROM} max={localDay()} disabled={mutation.isPending} onChange={set('paidOn')}/></label>
      <label>Monto (pesos)<Input type="number" inputMode="numeric" min={1} step={1} value={draft.amount} disabled={mutation.isPending} onChange={set('amount')}/></label>
      <label>Nota (opcional)<Textarea value={draft.note} maxLength={1000} rows={3} disabled={mutation.isPending} onChange={set('note')}/></label>
      {mutation.error && <p className={styles.error} role="alert">{mutation.error.message}</p>}
    </div>
    <DialogFooter>
      <Button variant="outline" disabled={mutation.isPending} disabledReason={BUSY} onClick={onClose}>Cancelar</Button>
      <Button disabled={!parsed.success || mutation.isPending} disabledReason={mutation.isPending ? BUSY : problem ?? undefined} onClick={() => { if (parsed.success) mutation.mutate(parsed.data); }}>{mutation.isPending ? 'Anotando…' : 'Anotar pago'}</Button>
    </DialogFooter>
  </DialogContent></Dialog>;
}

/** «Anular pago»: the reason is required; the payout stays listed as voided and stops counting in the balance. */
function VoidPayoutDialog({ payout, onClose }: { payout: SellerPayout | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = React.useState('');
  const mutation = useGuardedMutation({
    mutationFn: voidPayout,
    onSuccess: async () => {
      crmSuccess('Pago anulado');
      onClose();
      await qc.invalidateQueries({ queryKey: ADMIN_PAYOUTS_QUERY_KEY });
    },
    // Already voided (409) or gone (404): the list is stale, so reload it; the message stays in the dialog.
    onError: async error => { if (error instanceof CrmApiError && (error.status === 404 || error.status === 409)) await qc.invalidateQueries({ queryKey: ADMIN_PAYOUTS_QUERY_KEY }); },
  });
  const { reset } = mutation;
  React.useEffect(() => { if (payout) { setReason(''); reset(); } }, [payout, reset]);
  const valid = reason.trim().length >= 3;
  return <Dialog open={!!payout} onOpenChange={value => { if (!value && !mutation.isPending) onClose(); }}><DialogContent>
    <DialogHeader><DialogTitle>Anular pago</DialogTitle><DialogDescription>{payout ? `Pago de ${pesos({ amount: payout.amount })}. Queda en la lista como anulado y deja de contar en el saldo.` : ''}</DialogDescription></DialogHeader>
    <div className={styles.form}>
      <label>Motivo<Textarea value={reason} maxLength={1000} rows={3} disabled={mutation.isPending} onChange={event => setReason(event.target.value)}/></label>
      {mutation.error && <p className={styles.error} role="alert">{mutation.error.message}</p>}
    </div>
    <DialogFooter>
      <Button variant="outline" disabled={mutation.isPending} disabledReason={BUSY} onClick={onClose}>Cancelar</Button>
      <Button disabled={!valid || mutation.isPending} disabledReason={mutation.isPending ? BUSY : 'Escribí el motivo (3 caracteres o más).'} onClick={() => { if (payout) mutation.mutate({ id: payout.id, reason }); }}>{mutation.isPending ? 'Anulando…' : 'Anular pago'}</Button>
    </DialogFooter>
  </DialogContent></Dialog>;
}
