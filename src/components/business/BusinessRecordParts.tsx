import { AtSign, CalendarPlus, Clock, Ellipsis, Instagram, MessageCircle, NotebookPen, PenLine, Phone, Plus, type LucideIcon } from 'lucide-react';
import { referralModeOf, referralModeTag } from '../../helpers/referralMode';
import { Button } from '../Button';
import { CrmTag } from '../BusinessStatusChip';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../DropdownMenu';
import type { BusinessTask, CommercialDetail } from '../../endpoints/commercial.schema';
import { RECORD_CHANNEL_LABELS, dncBanner, nextTaskBanner, soldPendingBanner, type RecordChannel } from '../../helpers/businessRecord';
import { BusinessReadOnlyBanner } from './BusinessReadOnlyBanner';
import { trialUntilText } from '../../helpers/hospedaLinkRules';
import { VOCAB } from '../../content/vocabulary';
import styles from './Business.module.css';

const ICONS: Readonly<Record<RecordChannel, LucideIcon>> = { whatsapp: MessageCircle, call: Phone, instagram: Instagram, email: AtSign };
const ORDER: readonly RecordChannel[] = ['whatsapp', 'call', 'instagram', 'email'];
/** Short add labels used when the channel row is narrow («+ WhatsApp»); the full «Agregar …» stays as the accessible name. */
const ADD_SHORT_LABELS: Readonly<Record<RecordChannel, string>> = { whatsapp: 'WhatsApp', call: 'Teléfono fijo', instagram: 'Instagram', email: 'Email' };

/**
 * Channel buttons of the header: labelled (desktop, M4) or icon-only (M4b). `state` holds the reason a channel is off. A channel listed in
 * `add` (record only, see `recordChannelActions`) shows that «Agregar …» label instead and calls `onAdd`, which opens the business editor;
 * icon-only, it carries a visible «+» badge, since a tooltip never shows on touch.
 */
export function ChannelButtons({ state, onChannel, add, onAdd, variant = 'labelled' }: { state: Record<RecordChannel, string>; onChannel: (channel: RecordChannel) => void; add?: Partial<Record<RecordChannel, string>>; onAdd?: (channel: RecordChannel) => void; variant?: 'labelled' | 'icon' }) {
  return <>{ORDER.map(channel => { const Icon = ICONS[channel], addLabel = onAdd ? add?.[channel] : undefined, label = addLabel ?? RECORD_CHANNEL_LABELS[channel], reason = addLabel ? '' : state[channel];
    const onClick = () => addLabel ? onAdd?.(channel) : onChannel(channel), addClass = addLabel ? ` ${styles.addAction}` : '';
    return variant === 'icon'
      ? <Button key={channel} size="icon" variant="outline" className={styles.iconAction + addClass} data-channel={channel} data-add={addLabel ? '' : undefined} aria-label={label} title={addLabel} disabled={!!reason} disabledReason={reason} onClick={onClick}><Icon size={19} aria-hidden="true"/>{addLabel && <span className={styles.addBadge} aria-hidden="true"><Plus size={10} strokeWidth={3}/></span>}</Button>
      : <Button key={channel} size="lg" variant="outline" className={styles.act + addClass} data-channel={channel} data-add={addLabel ? '' : undefined} aria-label={addLabel} title={addLabel} disabled={!!reason} disabledReason={reason} onClick={onClick}><Icon size={18} aria-hidden="true"/>{addLabel ? <><span className={styles.addFull}>{addLabel}</span><span className={styles.addShort} aria-hidden="true">+ {ADD_SHORT_LABELS[channel]}</span></> : label}</Button>; })}</>;
}

/** «Registrar comunicación» (primary), «Agregar nota» / «Nota» and, when `onTask` is given (desktop header), «Cargar tarea». */
export function RecordPrimaryActions({ registerReason, noteReason, onRegister, onNote, shortNote = false, onTask, taskReason = '' }: { registerReason: string; noteReason: string; onRegister: () => void; onNote: () => void; shortNote?: boolean; onTask?: () => void; taskReason?: string }) {
  return <>
    <Button size="lg" className={styles.actMain} disabled={!!registerReason} disabledReason={registerReason} onClick={onRegister}><PenLine size={18} aria-hidden="true"/>{VOCAB.registerCommunication}</Button>
    <Button size="lg" variant="outline" className={styles.actNote} disabled={!!noteReason} disabledReason={noteReason} onClick={onNote}><NotebookPen size={18} aria-hidden="true"/>{shortNote ? VOCAB.note : VOCAB.addNote}</Button>
    {onTask && <Button size="lg" variant="outline" className={styles.actNote} disabled={!!taskReason} disabledReason={taskReason} onClick={onTask}><CalendarPlus size={18} aria-hidden="true"/>Cargar tarea</Button>}
  </>;
}

/** Entries of the «…» menu, already filtered by role and state. */
export type RecordMenuActions = { onVerify?: () => void; /** Admin: «Cambiar responsable». */ onChangeResponsible?: () => void; onReportNotExists?: () => void; onRecordDnc?: () => void; onRefer?: () => void; /** Admin, referred business: «Cerrar ayuda» / «Devolver al vendedor» and the switch to the other mode. */ referral?: { endLabel: string; onEnd: () => void; switchLabel: string; onSwitch: () => void }; onClearDnc?: () => void; onArchive?: () => void; onTrash?: () => void };

/** «…» menu (spec 111 §Ficha): verify, report «no existe», «Pidió no ser contactado», «Derivar al admin» and, for admins, «Cambiar responsable», «Quitar No contactar», archive and trash. */
export function RecordActionsMenu({ actions, archived }: { actions: RecordMenuActions; archived: boolean }) {
  const main = [
    actions.onVerify && <DropdownMenuItem key="verify" onSelect={actions.onVerify}>Marcar como verificado</DropdownMenuItem>,
    actions.onReportNotExists && <DropdownMenuItem key="report" onSelect={actions.onReportNotExists}>Avisar que no existe</DropdownMenuItem>,
    actions.onRecordDnc && <DropdownMenuItem key="dnc" onSelect={actions.onRecordDnc}>Pidió no ser contactado</DropdownMenuItem>,
    actions.onRefer && <DropdownMenuItem key="refer" onSelect={actions.onRefer}>Derivar al admin</DropdownMenuItem>,
    actions.referral && <DropdownMenuItem key="unrefer" onSelect={actions.referral.onEnd}>{actions.referral.endLabel}</DropdownMenuItem>,
    actions.referral && <DropdownMenuItem key="switch-referral" onSelect={actions.referral.onSwitch}>{actions.referral.switchLabel}</DropdownMenuItem>,
  ].filter(Boolean);
  const admin = [
    actions.onChangeResponsible && <DropdownMenuItem key="responsible" onSelect={actions.onChangeResponsible}>Cambiar responsable</DropdownMenuItem>,
    actions.onClearDnc && <DropdownMenuItem key="clear-dnc" onSelect={actions.onClearDnc}>Quitar «No contactar»</DropdownMenuItem>,
    actions.onArchive && <DropdownMenuItem key="archive" onSelect={actions.onArchive}>{archived ? 'Desarchivar' : 'Archivar'}</DropdownMenuItem>,
    actions.onTrash && <DropdownMenuItem key="trash" onSelect={actions.onTrash}>Mandar a la Papelera</DropdownMenuItem>,
  ].filter(Boolean);
  if (!main.length && !admin.length) return null;
  return <DropdownMenu><DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label="Más acciones"><Ellipsis size={20} aria-hidden="true"/></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end">{main}{main.length > 0 && admin.length > 0 && <DropdownMenuSeparator/>}{admin}</DropdownMenuContent></DropdownMenu>;
}

/** Chips next to the status: «Sin verificar», «No contactar», «Ayuda del admin» / «Pasado al admin», «Archivado». */
export function RecordFlags({ account }: { account: CommercialDetail['account'] }) {
  return <>
    {!account.verified && <CrmTag tone="unverified">{VOCAB.unverified}</CrmTag>}
    {account.doNotContact && <CrmTag tone="dnc">No contactar</CrmTag>}
    {referralModeOf({ account }) && <CrmTag tone="reply">{referralModeTag[referralModeOf({ account })!]}</CrmTag>}
    {account.archivedAt && <CrmTag>Archivado</CrmTag>}
  </>;
}

/** Smoke 3 m5: why an archived record is read-only, and who can bring it back. */
export const archivedBanner = ({ canModify }: { canModify: boolean }): string => canModify ? 'Este negocio está archivado. Lo podés desarchivar desde «Más acciones».' : 'Este negocio está archivado. Pedile al admin que lo reactive.';

/** Special-case banners (tablero 6 C, 6 D), the read-only banner of a business that is not the seller's and a pending «no existe» report. */
export function RecordBanners({ detail, dncSince, mergedFromCode = null }: { detail: CommercialDetail; dncSince: Date | null; mergedFromCode?: string | null }) {
  const sold = detail.pendingSale ? soldPendingBanner({ soldAt: detail.pendingSale.soldAt, previousStatus: detail.pendingSale.previousStatus, mine: detail.pendingSale.mine ?? true, markedByMe: detail.pendingSale.markedByMe ?? true, sellerName: detail.pendingSale.sellerName }) : null;
  const dnc = detail.account.doNotContact ? dncBanner({ since: dncSince }) : null;
  return <>
    {detail.access && <BusinessReadOnlyBanner accountId={String(detail.account.id)} access={detail.access} responsibleName={detail.account.responsibleName}/>}
    {sold && <div className={`${styles.banner} ${styles.bannerWarn}`} role="status"><div>{sold.title}<small>{sold.detail}</small></div></div>}
    {detail.account.status === 'trial' && detail.trialEndsAt && <div className={`${styles.banner} ${styles.bannerInfo}`} role="status"><div>{trialUntilText({ endsAt: detail.trialEndsAt })}</div></div>}
    {dnc && <div className={`${styles.banner} ${styles.bannerDnc}`} role="status"><div>{dnc.title}<small>{dnc.detail}</small></div></div>}
    {mergedFromCode && <div className={`${styles.banner} ${styles.bannerInfo}`} role="status"><div>{`El negocio ${mergedFromCode} se fusionó con ${detail.account.code}. Su historial ahora está acá.`}</div></div>}
    {detail.account.archivedAt && <div className={`${styles.banner} ${styles.bannerInfo}`} role="status"><div>{archivedBanner({ canModify: detail.canModify })}</div></div>}
    {detail.pendingReport && <div className={`${styles.banner} ${styles.bannerInfo}`} role="status"><div>Avisaste que este negocio no existe. Un admin lo está revisando.</div></div>}
  </>;
}

/** «Próxima tarea» banner (desktop and M4) or the thin «Hoy: … · +N» strip (M4b). Hidden without pending tasks. */
export function NextTask({ tasks, today, variant = 'banner', onDone, onPostpone, onMore, doneBusy, postponeReason, doneReason }: { tasks: readonly BusinessTask[]; today: string; variant?: 'banner' | 'card' | 'strip'; onDone: (task: BusinessTask) => void; onPostpone?: (task: BusinessTask) => void; onMore: () => void; doneBusy: boolean; postponeReason?: string; doneReason?: string }) {
  const next = nextTaskBanner({ tasks, today });
  if (!next) return null;
  const done = <Button size="sm" variant="outline" disabled={doneBusy || !!doneReason} disabledReason={doneBusy ? 'Estamos guardando.' : doneReason} onClick={() => onDone(next.task)}>{doneBusy ? 'Guardando…' : 'Hecha'}</Button>;
  const more = next.more > 0 && <button type="button" className={styles.linkButton} onClick={onMore}>+{next.more} {next.more === 1 ? 'tarea más' : 'tareas más'}</button>;
  if (variant === 'strip') return <div className={styles.nextStrip} data-overdue={next.overdue || undefined}><div className={styles.grow}><b>{next.when === 'hoy' ? 'Hoy' : next.when}:</b> {next.task.title}{next.more > 0 && <span className={styles.stripMore}> · +{next.more}</span>}</div>{done}</div>;
  return <div className={variant === 'card' ? styles.nextCard : styles.next} data-overdue={next.overdue || undefined}>
    <Clock size={18} aria-hidden="true"/>
    <div className={styles.nextText}>{VOCAB.nextTask}: <b>{next.when}</b> · {next.task.title}{more && <> {more}</>}</div>
    {onPostpone && <Button size="sm" variant="ghost" disabled={!!postponeReason} disabledReason={postponeReason} onClick={() => onPostpone(next.task)}>Cambiar fecha</Button>}
    {done}
  </div>;
}
