import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useMediaQuery } from '@mantine/hooks';
import { ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../Button';
import { Input } from '../Input';
import { BusinessStatusChip } from '../BusinessStatusChip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../DropdownMenu';
import { CrmDialog, CrmDrawer } from '../ui/CrmDialog';
import { CrmDateInput } from '../ui/CrmDateInput';
import { changeBusinessStatus, type InputType as StatusInput } from '../../endpoints/business_status_POST.schema';
import { businessStatusLabels, MANUAL_STATUS_HELP, manualStatusMenu, isSalePreviousStatus, SELLER_STATUS_LOCKED, type BusinessStatus } from '../../helpers/businessStatus';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { localDay } from '../../helpers/workDates';
import { nextBusinessDay } from '../../helpers/crmDates';
import { SALE_REJECTED_RETAKE_HINT } from '../../helpers/communicationOutcome';
import { reasonBlocked, retakeBlocked } from '../../helpers/saleReview';
import { createdTaskSentence, statusMenuOptions } from '../../helpers/businessRecord';
import { AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import styles from './Business.module.css';

/** The business whose status changes. */
export type StatusTarget = { id: string; code: string; name: string; status: BusinessStatus };
type Retake = NonNullable<StatusInput['retake']>;
type RetakeChoice = 'in_3_months' | 'in_6_months' | 'pick' | 'never';
const RETAKE_LABELS: Readonly<Record<RetakeChoice, string>> = { in_3_months: 'En 3 meses', in_6_months: 'En 6 meses', pick: 'Elegir fecha…', never: 'Nunca' };

/** Builds the `retake` of «No le interesa» from the chips (a picked date is required for «Elegir fecha…»). */
export function retakeValue({ choice, date }: { choice: RetakeChoice; date: string }): Retake | null {
  if (choice === 'never') return 'never';
  if (choice === 'pick') return date ? { kind: 'date', date } : null;
  return { kind: 'preset', choice };
}

/**
 * Status chip that opens the manual change (spec 111 §Ficha, tablero 6 A/B, M6). Desktop: a menu under the chip; phone: a bottom sheet.
 * «No le interesa» asks «¿Lo retomamos más adelante?» and an optional reason; «Vendido» asks for confirmation (it creates the pending sale).
 * Sellers see the options disabled with «Solo un admin puede cambiarlo» while the business is Vendido · por confirmar or Cliente.
 */
export function BusinessStatusMenu({ target, admin, readOnly = false, size = 'md', users = [], responsibleEmail = null }: { target: StatusTarget; admin: boolean; readOnly?: boolean; size?: 'md' | 'sm'; /** Admin: active users for «Registrar la venta» (sellers, plus the responsible when it is an admin: a handed-over business). */users?: readonly SaleUser[]; responsibleEmail?: string | null }) {
  const queryClient = useQueryClient();
  const phone = useMediaQuery('(max-width: 767px)', false, { getInitialValueInEffect: false });
  const [sheet, setSheet] = React.useState(false);
  const [pending, setPending] = React.useState<BusinessStatus | null>(null);
  const [rejectTo, setRejectTo] = React.useState<BusinessStatus | null>(null);
  const { options, locked } = statusMenuOptions({ status: target.status, admin });
  const pendingRef = React.useRef(pending); pendingRef.current = pending;
  const rejectRef = React.useRef(rejectTo); rejectRef.current = rejectTo;
  const mutation = useGuardedMutation({
    mutationFn: (input: Omit<StatusInput, 'accountId' | 'expectedStatus'>) => changeBusinessStatus({ accountId: target.id, expectedStatus: target.status, ...input }),
    onSuccess: async (result, input) => {
      setPending(null); setRejectTo(null); setSheet(false);
      crmSuccess(`Estado: ${businessStatusLabels[result.status]}`, undefined, result.createdTask ? createdTaskSentence({ task: result.createdTask }) : input.reason ? `Motivo: ${input.reason}` : undefined);
      await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    },
    onError: (failure: Error, input) => { if (!pendingRef.current && !rejectRef.current) toast.error(failure.message, { action: { label: 'Reintentar', onClick: () => mutation.mutate(input) } }); },
  });
  const choose = (status: BusinessStatus) => {
    setSheet(false);
    // M-B: leaving Vendido · por confirmar for anything but Cliente rejects the sale, with the same dialog as «Para revisar».
    if (target.status === 'sold_pending' && status !== 'client') { mutation.reset(); setRejectTo(status); return; }
    if (status === 'not_interested' || status === 'sold_pending' || status === 'client') { mutation.reset(); setPending(status); return; }
    mutation.mutate({ status });
  };
  const chip = <span className={styles.statusTrigger} data-size={size}><BusinessStatusChip status={target.status}/>{!readOnly && <ChevronDown size={15} aria-hidden="true"/>}</span>;
  if (readOnly) return chip;
  const option = (status: BusinessStatus) => <span className={styles.statusOption}><BusinessStatusChip status={status === 'sold_pending' ? 'client' : status} label={manualStatusMenu[status].label}/><small>{manualStatusMenu[status].hint}</small></span>;
  const optionLabel = (status: BusinessStatus) => status === 'sold_pending' ? manualStatusMenu.sold_pending.label : businessStatusLabels[status];
  const trigger = <button type="button" className={styles.statusButton} aria-label={`Estado: ${businessStatusLabels[target.status]}. Cambiar estado`} disabled={mutation.isPending} {...(phone ? { onClick: () => setSheet(true) } : {})}>{chip}</button>;
  // No `onClick` key at all on desktop: ControlTarget spreads the child's props last, so even `onClick={undefined}` would erase the menu's handler.
  return <>
    {phone ? trigger : <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {locked && <DropdownMenuLabel>{SELLER_STATUS_LOCKED}</DropdownMenuLabel>}
        {options.filter(o => o.status !== 'not_interested').map(o => <DropdownMenuItem key={o.status} disabled={o.disabled} aria-label={optionLabel(o.status)} onSelect={() => choose(o.status)}>{option(o.status)}</DropdownMenuItem>)}
        <DropdownMenuSeparator/>
        {options.filter(o => o.status === 'not_interested').map(o => <DropdownMenuItem key={o.status} disabled={o.disabled} aria-label={optionLabel(o.status)} onSelect={() => choose(o.status)}>{option(o.status)}</DropdownMenuItem>)}
        <p className={styles.statusHelp}>{MANUAL_STATUS_HELP}</p>
      </DropdownMenuContent>
    </DropdownMenu>}
    {phone && <CrmDrawer opened={sheet} onClose={() => setSheet(false)} position="bottom" size="auto" title="Estado del negocio" classNames={{ content: styles.sheet }}>
      <div className={styles.sheetBody}>
        <p className={styles.muted}>{locked ? SELLER_STATUS_LOCKED : MANUAL_STATUS_HELP}</p>
        {options.map(o => <button key={o.status} type="button" className={`${styles.sheetOption} ${o.status === target.status ? styles.sheetOptionOn : ''}`} disabled={o.disabled} aria-label={optionLabel(o.status)} onClick={() => choose(o.status)}>{option(o.status)}</button>)}
        <Button size="lg" variant="outline" onClick={() => setSheet(false)}>Cancelar</Button>
      </div>
    </CrmDrawer>}
    {pending === 'not_interested' && <NotInterestedDialog target={target} saving={mutation.isPending} error={mutation.error?.message ?? null} onClose={() => setPending(null)} onSave={input => mutation.mutate(input)}/>}
    {rejectTo && <RejectSaleDialog target={target} to={rejectTo} saving={mutation.isPending} error={mutation.error?.message ?? null} onClose={() => setRejectTo(null)} onSave={input => mutation.mutate(input)}/>}
    {pending === 'client' && <ClientDialog target={target} sellers={users.filter(u => u.role === 'user' || u.email === responsibleEmail)} responsibleEmail={responsibleEmail} saving={mutation.isPending} error={mutation.error?.message ?? null} onClose={() => setPending(null)} onSave={input => mutation.mutate(input)}/>}
    {pending === 'sold_pending' && <CrmDialog opened busy={mutation.isPending} onClose={() => setPending(null)} title="Marcar como vendido" description={`${target.name} ${target.code}`}>
      <p>Queda como Cliente cuando un admin lo confirme. Te creamos la tarea “Preguntarle cómo le va” para dentro de una semana.</p>
      {mutation.error && <p role="alert" className={styles.errorText}>{mutation.error.message}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={() => setPending(null)} disabled={mutation.isPending} disabledReason="Estamos guardando el estado.">Cancelar</Button>
        <Button onClick={() => mutation.mutate({ status: 'sold_pending' })} disabled={mutation.isPending} disabledReason="Estamos guardando el estado.">{mutation.isPending ? 'Guardando…' : mutation.error ? 'Reintentar' : 'Marcar como vendido'}</Button>
      </div>
    </CrmDialog>}
  </>;
}

/**
 * M-B: the admin leaves Vendido · por confirmar for a status other than Cliente. It is a rejection, as in «Para revisar»: required reason and
 * «¿Cuándo retomar?» (next business day by default); the seller gets the «Retomar» step and a notice.
 */
function RejectSaleDialog({ target, to, saving, error, onClose, onSave }: { target: StatusTarget; to: BusinessStatus; saving: boolean; error: string | null; onClose: () => void; onSave: (input: { status: BusinessStatus; reason: string; retakeOn: string }) => void }) {
  const today = localDay();
  const [reason, setReason] = React.useState('');
  const [retakeOn, setRetakeOn] = React.useState(() => nextBusinessDay({ today }));
  const blocked = reasonBlocked({ text: reason, min: 3 }) || retakeBlocked({ retakeOn, today });
  return <CrmDialog opened busy={saving} onClose={onClose} title="Rechazar venta" description={`${target.name} ${target.code} · Vuelve a ${businessStatusLabels[to]}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!blocked) onSave({ status: to, reason: reason.trim(), retakeOn }); }}>
      <label className={styles.field}>Motivo del rechazo<Input value={reason} maxLength={500} onChange={event => setReason(event.target.value)} disabled={saving} required/></label>
      <label className={styles.field}>¿Cuándo retomar?<CrmDateInput value={retakeOn} min={today} onValueChange={setRetakeOn} disabled={saving} required/></label>
      <p className={styles.muted}>{SALE_REJECTED_RETAKE_HINT}</p>
      {error && <p role="alert" className={styles.errorText}>{error}</p>}
      {blocked && !saving && <p className={styles.muted}>{blocked}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={saving} disabledReason="Estamos guardando el estado.">Cancelar</Button>
        <Button type="submit" disabled={saving || !!blocked} disabledReason={saving ? 'Estamos guardando el estado.' : blocked}>{saving ? 'Guardando…' : error ? 'Reintentar' : 'Rechazar venta'}</Button>
      </div>
    </form>
  </CrmDialog>;
}

/** An active user the admin can credit with the sale. */
export type SaleUser = { email: string; displayName: string; role: 'admin' | 'user' };

/** Default seller of «Registrar la venta»: the responsible when it is an active seller, otherwise none (the admin picks). */
export const defaultSaleSeller = ({ sellers, responsibleEmail }: { sellers: readonly SaleUser[]; responsibleEmail: string | null }): string => sellers.some(s => s.email === responsibleEmail) ? responsibleEmail! : '';

/**
 * Owner decision N7: the admin confirms «Cliente». «Registrar la venta» is optional and unchecked (the sale may not come from a seller);
 * checked, it asks for the seller and creates a sale already confirmed. Leaving Vendido · por confirmar confirms the pending sale instead.
 */
function ClientDialog({ target, sellers, responsibleEmail, saving, error, onClose, onSave }: { target: StatusTarget; sellers: readonly SaleUser[]; responsibleEmail: string | null; saving: boolean; error: string | null; onClose: () => void; onSave: (input: { status: 'client'; sale?: { sellerEmail: string } }) => void }) {
  const [record, setRecord] = React.useState(false);
  const [seller, setSeller] = React.useState(() => defaultSaleSeller({ sellers, responsibleEmail }));
  // A sale is recorded only from a status that can start one (not Vendido · por confirmar, nor En prueba: Hospeda attributes it).
  const canRecord = isSalePreviousStatus(target.status);
  const missing = record && !seller;
  return <CrmDialog opened busy={saving} onClose={onClose} title="Marcar como Cliente" description={`${target.name} ${target.code}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (!missing) onSave({ status: 'client', ...(record && canRecord ? { sale: { sellerEmail: seller } } : {}) }); }}>
      {canRecord ? <>
        <label className={styles.checkField}><input type="checkbox" checked={record} disabled={saving} onChange={event => setRecord(event.target.checked)}/>Registrar la venta</label>
        <p className={styles.muted}>{record ? 'La venta queda confirmada y cuenta en Ganancias para quien elijas.' : 'Sin registrar venta: pasa a Cliente y no suma en Ganancias.'}</p>
        {record && <label className={styles.field}>¿Quién hizo la venta?<select value={seller} disabled={saving} onChange={event => setSeller(event.target.value)} required>
          <option value="">Elegí una vendedora</option>
          {sellers.map(s => <option key={s.email} value={s.email}>{s.displayName}</option>)}
        </select></label>}
      </> : <p>{target.status === 'sold_pending' ? 'Se confirma la venta que está por confirmar.' : 'Pasa a Cliente sin registrar venta: la venta se atribuye al vincularlo con Hospeda.'}</p>}
      {error && <p role="alert" className={styles.errorText}>{error}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={saving} disabledReason="Estamos guardando el estado.">Cancelar</Button>
        <Button type="submit" disabled={saving || missing} disabledReason={saving ? 'Estamos guardando el estado.' : 'Elegí quién hizo la venta.'}>{saving ? 'Guardando…' : error ? 'Reintentar' : 'Marcar como Cliente'}</Button>
      </div>
    </form>
  </CrmDialog>;
}

/** Tablero 6 B: «¿Lo retomamos más adelante?» + «Motivo (opcional)». What was chosen stays on error. */
function NotInterestedDialog({ target, saving, error, onClose, onSave }: { target: StatusTarget; saving: boolean; error: string | null; onClose: () => void; onSave: (input: { status: 'not_interested'; retake: Retake; reason?: string }) => void }) {
  const [choice, setChoice] = React.useState<RetakeChoice>('never');
  const [date, setDate] = React.useState('');
  const [reason, setReason] = React.useState('');
  const retake = retakeValue({ choice, date });
  return <CrmDialog opened busy={saving} onClose={onClose} title="No le interesa" description={`${target.name} ${target.code}`}>
    <form className={styles.register} onSubmit={event => { event.preventDefault(); if (retake) onSave({ status: 'not_interested', retake, ...(reason.trim() ? { reason: reason.trim() } : {}) }); }}>
      <fieldset className={styles.step} disabled={saving}>
        <legend className={styles.stepQ}>¿Lo retomamos más adelante?</legend>
        <div className={styles.seg}>{(Object.keys(RETAKE_LABELS) as RetakeChoice[]).map(key => <button key={key} type="button" className={`${styles.opt} ${choice === key ? styles.optOn : ''}`} aria-pressed={choice === key} onClick={() => setChoice(key)}>{RETAKE_LABELS[key]}</button>)}</div>
        {choice === 'pick' && <label className={styles.field}>Fecha<CrmDateInput value={date} min={localDay()} onValueChange={setDate} required/></label>}
      </fieldset>
      <label className={styles.field}>Motivo (opcional)<Input value={reason} maxLength={500} placeholder="Ej.: ya está en otra guía, cierra en invierno" onChange={event => setReason(event.target.value)} disabled={saving}/></label>
      <p className={styles.muted}>Con fecha, aparece en el filtro “Para retomar” cuando llega el día.</p>
      {error && <p role="alert" className={styles.errorText}>{error}</p>}
      <div className={styles.dialogFoot}>
        <Button variant="outline" onClick={onClose} disabled={saving} disabledReason="Estamos guardando el estado.">Cancelar</Button>
        <Button type="submit" disabled={saving || !retake} disabledReason={saving ? 'Estamos guardando el estado.' : 'Elegí la fecha.'}>{saving ? 'Guardando…' : error ? 'Reintentar' : 'Guardar'}</Button>
      </div>
    </form>
  </CrmDialog>;
}
