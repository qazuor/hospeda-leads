import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../Button';
import { Textarea } from '../Textarea';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { CrmEmptyState } from '../ui/CrmEmptyState';
import { CrmDialog } from '../ui/CrmDialog';
import { getAdminReview, saveAdminReview, type MutationInput, type ReviewItem } from '../../endpoints/admin_review.schema';
import { ADMIN_REVIEW_QUERY_KEY } from '../../helpers/useNavigationBadges';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { shortDay } from '../../helpers/businessRecord';
import { localDay } from '../../helpers/workDates';
import { nextBusinessDay } from '../../helpers/crmDates';
import { SALE_REJECTED_RETAKE_HINT } from '../../helpers/communicationOutcome';
import { CrmDateInput } from '../ui/CrmDateInput';
import { pluralWord } from '../../content/vocabulary';
import { endReferralLabel, switchReferralLabel } from '../../helpers/referralMode';
import dialogStyles from '../business/Business.module.css';
import styles from './Admin.module.css';

const BUSY = 'La operación está en curso. Esperá a que termine para continuar.';
/** Key of one card, to show which one is saving. */
export const reviewItemKey = (item: ReviewItem): string => item.kind === 'sale' ? `sale:${item.saleId}` : item.kind === 'request' ? `request:${item.requestId}` : item.kind === 'referral' ? `referral:${item.account.id}` : `report:${item.reportId}`;
/** Reason dialog of the actions that ask for one. */
type Reason = { item: ReviewItem; action: 'reject_sale' | 'reject_request' | 'report_trash'; title: string; label: string; min: number; confirm: string };
export { reasonBlocked, retakeBlocked } from '../../helpers/saleReview';
import { reasonBlocked, retakeBlocked } from '../../helpers/saleReview';


/** Kind title and detail line of a card. Sellers' names are fine here: only admins see this queue. */
export function reviewCardText({ item }: { item: ReviewItem }): { title: string; detail: string } {
  if (item.kind === 'sale') return { title: 'Venta por confirmar', detail: `${item.sellerName} la marcó como vendida el ${shortDay({ day: localDay(new Date(item.soldAt)) }).toLowerCase()}${item.rubro ? ` · ${item.rubro}` : ''}` };
  if (item.kind === 'request' && item.requestKind === 'new_business' && !item.newBusiness) return { title: 'Pedido de alta', detail: `${item.requesterName} pidió crear otro negocio, pero el pedido no tiene datos válidos. Rechazalo y pedile que lo vuelva a cargar.` };
  if (item.kind === 'request' && item.newBusiness) {
    const { nombre, ciudad, rubro, whatsapp, telefono, perfilInstagram, reason } = item.newBusiness;
    return { title: 'Pedido de alta', detail: `${item.requesterName} pide crear «${nombre}» (${[ciudad, rubro, whatsapp ? `WhatsApp ${whatsapp}` : null, telefono ? `Fijo ${telefono}` : null, perfilInstagram].filter(Boolean).join(' · ')}): dice que es otro negocio, distinto de este${item.ownerName ? ` (lo tiene ${item.ownerName})` : ''}${reason ? `. Por qué: «${reason}»` : ''}` };
  }
  if (item.kind === 'request') {
    const owner = item.ownerName ? `hoy lo tiene ${item.ownerName}${item.lastContactDays === null ? ', sin contactos' : ` (último contacto hace ${item.lastContactDays} ${pluralWord(item.lastContactDays, 'día', 'días')})`}` : 'hoy no tiene responsable';
    return { title: 'Pedido de negocio', detail: `${item.requesterName} lo pide · ${owner}` };
  }
  if (item.kind === 'referral') {
    const who = item.sellerName ?? 'Quien lo derivó', note = item.note ? `: «${item.note}»` : '';
    return item.mode === 'help'
      ? { title: 'Pide ayuda al admin', detail: `${who} pide ayuda${note}. Sigue a cargo con sus tareas y la venta es suya. Cuando termines, cerrá la ayuda.` }
      : { title: 'Pasado al admin', detail: `${who} te lo pasó${note}. Está a tu cargo con sus tareas pendientes. Si se lo devolvés, vuelve con sus tareas pendientes.` };
  }
  return { title: 'Avisan que no existe', detail: `${item.reporterName} avisa que el negocio no existe${item.note ? `: «${item.note}»` : ''}` };
}

/**
 * «Para revisar» of Administración (spec 111 §Administración, tablero 17): sales to confirm, business requests (including «Es otro
 * negocio»: create it for the seller or answer that it is the same one), «no existe» reports and businesses referred to the admin, oldest first. Each action saves once (double submit blocked), keeps the reason on error and offers «Reintentar».
 */
export function AdminReviewQueue() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ADMIN_REVIEW_QUERY_KEY, queryFn: ({ signal }) => getAdminReview({ signal }) });
  const [working, setWorking] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState<Reason | null>(null);
  const [text, setText] = React.useState('');
  const [retakeOn, setRetakeOn] = React.useState('');
  const [cancelTasks, setCancelTasks] = React.useState<Extract<ReviewItem, { kind: 'sale' }> | null>(null);
  const save = useGuardedMutation({
    mutationFn: saveAdminReview,
    onSuccess: async result => { setReason(null); setText(''); setCancelTasks(null); toast.success(result.message ?? 'Listo.'); await Promise.all([qc.invalidateQueries({ queryKey: ADMIN_REVIEW_QUERY_KEY }), qc.invalidateQueries({ queryKey: ['commercial-detail'] }), qc.invalidateQueries({ queryKey: ['my-businesses'] })]); },
    onSettled: () => setWorking(null),
  });
  const run = (item: ReviewItem, input: MutationInput) => { setWorking(reviewItemKey(item)); save.mutate(input); };
  const ask = (next: Reason) => { save.reset(); setText(''); setRetakeOn(nextBusinessDay({ today: localDay() })); setReason(next); };
  if (q.error && !q.data) return <QueryErrorNotice error={q.error} onRetry={() => void q.refetch()} busy={q.isFetching} label="Reintentar"/>;
  if (!q.data) return <div className={styles.skeleton} role="status" aria-label="Cargando lo que hay para revisar"><i/><i/></div>;
  const submitReason = () => { if (!reason) return; const t = text.trim(); const { item } = reason;
    if (reason.action === 'reject_sale' && item.kind === 'sale') run(item, { action: 'reject_sale', saleId: item.saleId, reason: t, retakeOn });
    else if (reason.action === 'reject_request' && item.kind === 'request') run(item, { action: 'reject_request', requestId: item.requestId, ...(t ? { reason: t } : {}) });
    else if (reason.action === 'report_trash' && item.kind === 'not_exists') run(item, { action: 'report_trash', reportId: item.reportId, reason: t }); };
  const today = localDay();
  const blocked = reason ? reasonBlocked({ text, min: reason.min }) || (reason.action === 'reject_sale' ? retakeBlocked({ retakeOn, today }) : '') : '';
  return <>
    {!q.data.items.length ? <CrmEmptyState>No hay nada para revisar. Cuando una vendedora marque una venta, pida un negocio o derive uno al admin, aparece acá.</CrmEmptyState>
      : <ul className={styles.queue}>{q.data.items.map(item => { const key = reviewItemKey(item), busy = working === key, { title, detail } = reviewCardText({ item }), off = !!working || save.isPending;
        return <li key={key} className={styles.reviewCard} data-kind={item.kind}>
          <div className={styles.reviewBody}><span className={styles.reviewKind}>{title}</span>
            <b><Link to={`/accounts/${item.account.id}`}>{item.account.name}</Link> <span className={styles.code}>{item.account.code}</span>{item.account.city ? ` · ${item.account.city}` : ''}</b>
            <p>{detail}</p>
            {busy && save.error && !reason && <p role="alert" className={styles.error}>{save.error.message}</p>}</div>
          <div className={styles.reviewActions}>
            {item.kind === 'sale' && <>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => ask({ item, action: 'reject_sale', title: 'Rechazar venta', label: 'Motivo (lo ve la vendedora)', min: 3, confirm: 'Rechazar venta' })}>Rechazar</Button>
              <Button variant="outline" disabled={off || item.openTasks === 0} disabledReason={off ? BUSY : 'No tiene tareas de contacto pendientes para cancelar.'} onClick={() => { save.reset(); setCancelTasks(item); }}>Cancelar sus tareas</Button>
              <Button disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'confirm_sale', saleId: item.saleId })}>{busy ? 'Confirmando…' : 'Confirmar venta'}</Button></>}
            {item.kind === 'request' && item.requestKind !== 'new_business' && <>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => ask({ item, action: 'reject_request', title: 'Rechazar pedido', label: 'Motivo (opcional, lo ve quien lo pidió)', min: 0, confirm: 'Rechazar pedido' })}>Rechazar</Button>
              <Button disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'approve_request', requestId: item.requestId })}>{busy ? 'Guardando…' : `Pasárselo a ${item.requesterName}`}</Button></>}
            {item.kind === 'request' && item.requestKind === 'new_business' && item.newBusiness && <>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => ask({ item, action: 'reject_request', title: 'Es el mismo negocio', label: 'Motivo (opcional, lo ve quien lo pidió)', min: 0, confirm: 'No crearlo' })}>Es el mismo</Button>
              <Button disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'approve_request', requestId: item.requestId })}>{busy ? 'Creando…' : `Crearlo para ${item.requesterName}`}</Button></>}
            {item.kind === 'request' && item.requestKind === 'new_business' && !item.newBusiness &&
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => ask({ item, action: 'reject_request', title: 'Rechazar pedido', label: 'Motivo (opcional, lo ve quien lo pidió)', min: 0, confirm: 'Rechazar pedido' })}>Rechazar</Button>}
            {item.kind === 'referral' && <>
              <Button asChild variant="outline"><Link to={`/accounts/${item.account.id}`}>Abrir negocio</Link></Button>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'referral_mode', accountId: item.account.id, mode: item.mode === 'help' ? 'handover' : 'help' })}>{switchReferralLabel({ mode: item.mode })}</Button>
              <Button disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'referral_end', accountId: item.account.id })}>{busy ? 'Guardando…' : endReferralLabel({ mode: item.mode })}</Button></>}
            {item.kind === 'not_exists' && <>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'report_dismiss', reportId: item.reportId })}>Sí existe</Button>
              <Button variant="outline" disabled={off} disabledReason={BUSY} onClick={() => ask({ item, action: 'report_trash', title: 'Mandar a la Papelera', label: 'Motivo', min: 3, confirm: 'Mandar a la Papelera' })}>Papelera</Button>
              <Button disabled={off} disabledReason={BUSY} onClick={() => run(item, { action: 'report_archive', reportId: item.reportId })}>{busy ? 'Archivando…' : 'Archivar'}</Button></>}
          </div>
        </li>; })}</ul>}
    {reason && <CrmDialog opened busy={save.isPending} onClose={() => setReason(null)} title={reason.title} description={`${reason.item.account.name} ${reason.item.account.code}`}>
      <label className={styles.reasonField}>{reason.label}<Textarea value={text} maxLength={500} rows={3} disabled={save.isPending} onChange={e => setText(e.target.value)}/></label>
      {reason.action === 'reject_sale' && <label className={styles.reasonField}>¿Cuándo retomar?<CrmDateInput value={retakeOn} min={today} onValueChange={setRetakeOn} disabled={save.isPending} required/><small>{SALE_REJECTED_RETAKE_HINT}</small></label>}
      {save.error && <p role="alert" className={styles.error}>{save.error.message}</p>}
      {blocked && <p className={styles.muted}>{blocked}</p>}
      <div className={dialogStyles.dialogFoot}>
        <Button variant="outline" disabled={save.isPending} disabledReason={BUSY} onClick={() => setReason(null)}>Cancelar</Button>
        <Button variant="destructive" disabled={save.isPending || !!blocked} disabledReason={save.isPending ? BUSY : blocked} onClick={submitReason}>{save.isPending ? 'Guardando…' : save.error ? 'Reintentar' : reason.confirm}</Button>
      </div>
    </CrmDialog>}
    {cancelTasks && <CrmDialog opened busy={save.isPending} onClose={() => setCancelTasks(null)} title="Cancelar sus tareas" description={`${cancelTasks.account.name} ${cancelTasks.account.code}`}>
      <p>Se cancelan las tareas de contacto pendientes de este negocio. La venta sigue por confirmar: después la confirmás o la rechazás.</p>
      {save.error && <p role="alert" className={styles.error}>{save.error.message}</p>}
      <div className={dialogStyles.dialogFoot}>
        <Button variant="outline" disabled={save.isPending} disabledReason={BUSY} onClick={() => setCancelTasks(null)}>Volver</Button>
        <Button variant="destructive" disabled={save.isPending} disabledReason={BUSY} onClick={() => run(cancelTasks, { action: 'cancel_sale_tasks', saleId: cancelTasks.saleId })}>{save.isPending ? 'Cancelando…' : save.error ? 'Reintentar' : 'Cancelar sus tareas'}</Button>
      </div>
    </CrmDialog>}
  </>;
}
