import React from 'react';
import { LIST_RETURN_STATE, listReturnPath } from '../../helpers/listReturn';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMediaQuery } from '@mantine/hooks';
import { ChevronLeft } from 'lucide-react';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { QueryLoadingNotice } from '../QueryLoadingNotice';
import { BusinessContactDialog } from '../BusinessContactDialog';
import { CommercialEditor, type EditorTarget } from '../CommercialEditor';
import { BusinessNoteDialog } from '../myBusinesses/BusinessNoteDialog';
import { usePageCrumb } from '../AppLayout';
import { getCommercialDetail, saveCommercial, type BusinessTask, type CommercialDetail } from '../../endpoints/commercial.schema';
import { saveBusinessVerification } from '../../endpoints/business_verification_POST.schema';
import type { TimelineItem } from '../../endpoints/business_timeline_GET.schema';
import type { WorkTask } from '../../endpoints/work.schema';
import { useAuth } from '../../helpers/useAuth';
import { crmSuccess } from '../../helpers/crmFeedback';
import { useGuardedMutation } from '../../helpers/useGuardedMutation';
import { localDay } from '../../helpers/workDates';
import { mainPersonLabel, recordChannelActions, recordChannelState, recordLockedReason, requestedChannel, type RecordChannel } from '../../helpers/businessRecord';
import { BusinessStatusMenu } from './BusinessStatusMenu';
import { RegisterCommunicationDialog, AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import { BusinessTimeline, dncSince as findDncSince } from './BusinessTimeline';
import { BusinessDataPanel, ResponsibleCard } from './BusinessDataPanel';
import { BusinessTasksPanel, businessTasksKey, loadBusinessTasks, useCompleteTask } from './BusinessTasksPanel';
import { ChangeResponsibleDialog } from './ChangeResponsibleDialog';
import { BusinessTaskDialog, CallDialog, PostponeTaskDialog, ReasonDialog, callablePhones } from './BusinessRecordDialogs';
import { ChannelButtons, NextTask, RecordActionsMenu, RecordBanners, RecordFlags, RecordPrimaryActions, type RecordMenuActions } from './BusinessRecordParts';
import { BusinessMobileRecord } from './BusinessMobileRecord';
import { ReferDialog, ReferralAdminDialog } from './ReferDialog';
import { endReferralLabel, referralModeOf, switchReferralLabel, type ReferralMode } from '../../helpers/referralMode';
import { BusinessAccessRequest, businessAccessAccountId, businessAccessCode, businessAccessFacts, businessAccessRequestKind } from './BusinessAccessRequest';
import { forgetBusinessQueries } from '../../helpers/businessQueries';
import { VOCAB } from '../../content/vocabulary';
import styles from './Business.module.css';

type Dialog =
  | { kind: 'register'; openedFrom: 'whatsapp' | 'call' | 'general'; fromTaskId?: string }
  | { kind: 'note' } | { kind: 'call' } | { kind: 'message'; channel: 'whatsapp' | 'instagram' | 'email' }
  | { kind: 'editor'; target: EditorTarget } | { kind: 'postpone'; task: WorkTask } | { kind: 'task' } | { kind: 'responsible' }
  | { kind: 'not_exists' } | { kind: 'dnc' } | { kind: 'dnc_clear' } | { kind: 'refer' } | { kind: 'referral'; mode: ReferralMode; action: 'end' | 'switch' };

/** Everything both layouts of the record need: data, derived reasons and the actions that open dialogs. */
export type RecordModel = {
  detail: CommercialDetail; admin: boolean; today: string; person: string | null;
  /** Smoke 3 m5: archived and not writable by the viewer: the banner explains and the contact actions are hidden. */
  archivedReadOnly: boolean;
  /** Owner decision 2026-12-19: a seller reads a business that is not hers; the contact and register actions are hidden and the banner offers «Reclamar». */
  foreign: boolean;
  /** Smoke 3 m6: code of the merged business the user opened, shown as a banner on the business that remained. */
  mergedFromCode: string | null;
  channelState: Record<RecordChannel, string>; registerReason: string; noteReason: string;
  /** «Agregar …» label of each channel the viewer can fill in instead of opening it (see `recordChannelActions`). */
  channelAdd: Partial<Record<RecordChannel, string>>; addChannel: (channel: RecordChannel) => void;
  menu: RecordMenuActions; dncSince: Date | null; onTimelineLoaded: (items: TimelineItem[]) => void;
  openChannel: (channel: RecordChannel) => void; openRegister: () => void; openNote: () => void;
  completeTask: (task: BusinessTask) => void; completing: boolean; postpone: (task: BusinessTask) => void; postponeReason: string;
  openPostponeWork: (task: WorkTask) => void; openNewTask: () => void; verify: () => void; verifying: boolean;
  editAccount: () => void; editContact: (contact?: CommercialDetail['contacts'][number]) => void; showTasks: () => void;
};

/**
 * The business record (spec 111 §Ficha, tableros 4 y 6, M4, M4b, M6) at `/accounts/:accountId`. Loads the detail, opens the channel
 * action requested by `?contact=` (Mis negocios) or the dialog requested by `?register=` (user script), and renders the desktop layout of
 * the mockup or, on phones, {@link BusinessMobileRecord} with its collapsing header.
 */
export function BusinessRecord({ accountId }: { accountId: string }) {
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const phone = useMediaQuery('(max-width: 767px)', false, { getInitialValueInEffect: false });
  const query = useQuery({ queryKey: ['commercial-detail', accountId], queryFn: ({ signal }) => getCommercialDetail(accountId, { signal }) });
  const accessCode = !admin ? businessAccessCode({ error: query.error }) : null;
  const tasks = useQuery({ queryKey: businessTasksKey(accountId), queryFn: () => loadBusinessTasks(accountId), enabled: !!query.data && !accessCode });
  React.useEffect(() => { if (accessCode) forgetBusinessQueries({ queryClient, accountId, keepDetail: true }); }, [accessCode, queryClient, accountId]);
  usePageCrumb(accessCode ? undefined : query.data?.account.nombre);
  const [dialog, setDialog] = React.useState<Dialog | null>(null);
  const [dncDay, setDncDay] = React.useState<Date | null>(null);
  const [params, setParams] = useSearchParams();
  const handledParams = React.useRef(false);
  const { busy: completing, complete } = useCompleteTask();
  const verifyMutation = useGuardedMutation({
    mutationFn: () => saveBusinessVerification({ action: 'verify', accountId }),
    onSuccess: async () => { crmSuccess('Negocio verificado'); await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] }))); },
  });
  const detail = query.data;
  const openChannel = React.useCallback((channel: RecordChannel) => setDialog(channel === 'call' ? { kind: 'call' } : { kind: 'message', channel }), []);
  React.useEffect(() => {
    if (!detail || handledParams.current) return;
    handledParams.current = true;
    const { contact, register } = requestedChannel({ params });
    if (!contact && !register) return;
    const state = recordChannelState({ account: detail.account, contacts: detail.contacts });
    const blocked = !detail.canModify || detail.account.doNotContact;
    if (register && !blocked) setDialog({ kind: 'register', openedFrom: register });
    else if (contact && !blocked && !state[contact]) openChannel(contact);
    const next = new URLSearchParams(params); next.delete('contact'); next.delete('register'); setParams(next, { replace: true });
  }, [detail, params, setParams, openChannel]);
  // Smoke 3 m6: an id merged into another business moves to the business that remained, which says so.
  const location = useLocation();
  const mergedFromState = (location.state as { mergedFrom?: unknown } | null)?.mergedFrom;
  const mergedFromCode = typeof mergedFromState === 'string' ? mergedFromState : null;
  React.useEffect(() => {
    if (detail?.mergedFrom && String(detail.account.id) !== accountId) navigate(`/accounts/${detail.account.id}${window.location.search}`, { replace: true, state: { mergedFrom: detail.mergedFrom.code } });
  }, [detail, accountId, navigate]);
  const onTimelineLoaded = React.useCallback((items: TimelineItem[]) => setDncDay(findDncSince({ items })), []);
  if (!detail && query.isPending) return <main className={styles.page}><QueryLoadingNotice>Cargando negocio…</QueryLoadingNotice></main>;
  // Smoke 3 m7: an access error wins over stale cached data, so the record (and its task and history queries) never mounts without access.
  if (accessCode) return <main className={styles.page}><BusinessAccessRequest accountId={businessAccessAccountId({ error: query.error }) ?? accountId} code={accessCode} requestKind={businessAccessRequestKind({ error: query.error })} facts={businessAccessFacts({ error: query.error })}/></main>;
  if (!detail) return <main className={styles.page}><QueryErrorNotice error={query.error!} onRetry={() => void query.refetch()} busy={query.isFetching} label="Reintentar negocio"/></main>;
  const { account } = detail;
  const id = String(account.id);
  const lockedReason = recordLockedReason({ account, canModify: detail.canModify, admin });
  // Owner decision N15: a note is not a contact, so No contactar does not lock «Agregar nota»; archived or someone else's still does.
  const noteReason = detail.canAddNote ? '' : lockedReason || 'Solo su responsable o un admin puede agregar notas en este negocio.';
  const baseChannels = recordChannelState({ account, contacts: detail.contacts });
  const channelActions = recordChannelActions({ account, contacts: detail.contacts, canModify: detail.canModify, admin });
  const channelState = Object.fromEntries(Object.entries(channelActions).map(([key, action]) => [key, action.kind === 'off' ? action.reason : ''])) as Record<RecordChannel, string>;
  const channelAdd = Object.fromEntries(Object.entries(channelActions).flatMap(([key, action]) => action.kind === 'add' ? [[key, action.label]] : [])) as Partial<Record<RecordChannel, string>>;
  const addChannel = (channel: RecordChannel) => { const action = channelActions[channel]; if (action.kind === 'add') setDialog({ kind: 'editor', target: { kind: 'account', item: account, focus: action.field } }); };
  const findWork = (task: BusinessTask) => tasks.data?.tasks.find(t => t.id === task.id);
  const own = detail.canModify;
  const referralMode = referralModeOf({ account });
  const menu: RecordMenuActions = {
    onVerify: own && !account.verified ? () => verifyMutation.mutate() : undefined,
    onReportNotExists: own && !detail.pendingReport && !admin ? () => setDialog({ kind: 'not_exists' }) : undefined,
    onRecordDnc: own && !account.doNotContact ? () => setDialog({ kind: 'dnc' }) : undefined,
    // Smoke 3 C10/m5: «Derivar al admin» is the seller's action, and an archived business cannot be referred.
    onRefer: !admin && !detail.access && !account.referredToLeandro && !account.deletedAt && !account.archivedAt ? () => setDialog({ kind: 'refer' }) : undefined,
    referral: admin && referralMode && !account.deletedAt ? { endLabel: endReferralLabel({ mode: referralMode }), onEnd: () => setDialog({ kind: 'referral', mode: referralMode, action: 'end' }),
      switchLabel: switchReferralLabel({ mode: referralMode }), onSwitch: () => setDialog({ kind: 'referral', mode: referralMode, action: 'switch' }) } : undefined,
    onChangeResponsible: admin && !account.deletedAt && !account.mergedIntoId ? () => setDialog({ kind: 'responsible' }) : undefined,
    onClearDnc: admin && account.doNotContact && !account.deletedAt ? () => setDialog({ kind: 'dnc_clear' }) : undefined,
    onArchive: admin ? () => setDialog({ kind: 'editor', target: { kind: 'archive' } }) : undefined,
    onTrash: admin ? () => setDialog({ kind: 'editor', target: { kind: 'delete_account' } }) : undefined,
  };
  const model: RecordModel = {
    detail, admin, today: localDay(), person: mainPersonLabel({ contacts: detail.contacts }), archivedReadOnly: !!account.archivedAt && !own, foreign: !!detail.access, mergedFromCode,
    channelState, channelAdd, addChannel, registerReason: lockedReason, noteReason, menu, dncSince: dncDay, onTimelineLoaded,
    openChannel, openRegister: () => setDialog({ kind: 'register', openedFrom: 'general' }), openNote: () => setDialog({ kind: 'note' }),
    completeTask: task => void complete({ id: task.id, title: task.title, updatedAt: findWork(task)?.updatedAt }), completing: !!completing,
    postpone: task => { const work = findWork(task); if (work) setDialog({ kind: 'postpone', task: work }); },
    postponeReason: !own ? lockedReason : tasks.isPending ? 'Cargando las tareas…' : tasks.error ? 'No se pudieron cargar las tareas.' : '',
    openPostponeWork: task => setDialog({ kind: 'postpone', task }), openNewTask: () => setDialog({ kind: 'task' }),
    verify: () => verifyMutation.mutate(), verifying: verifyMutation.isPending,
    editAccount: () => setDialog({ kind: 'editor', target: { kind: 'account', item: account } }),
    editContact: contact => setDialog({ kind: 'editor', target: { kind: 'contact', item: contact } }),
    showTasks: () => document.getElementById('tareas')?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
  };
  const business = { id, code: account.code, name: account.nombre };
  const close = () => setDialog(null);
  const dialogs = <>
    {dialog?.kind === 'register' && <RegisterCommunicationDialog target={{ ...business, person: model.person, status: account.status, verified: account.verified, noAnswerStreak: account.noAnswerStreak }} openedFrom={dialog.openedFrom} phoneless={!!baseChannels.whatsapp && !!baseChannels.call} instagram={!baseChannels.instagram} fromTaskId={dialog.fromTaskId} onClose={close} onReload={() => void query.refetch()}/>}
    {dialog?.kind === 'note' && <BusinessNoteDialog target={business} onClose={close}/>}
    {dialog?.kind === 'call' && <CallDialog name={account.nombre} code={account.code} phones={callablePhones({ account, contacts: detail.contacts })} onClose={close} onRegister={() => setDialog({ kind: 'register', openedFrom: 'call' })}/>}
    {dialog?.kind === 'message' && <BusinessContactDialog detail={detail} initialChannel={dialog.channel} onClose={close}/>}
    {dialog?.kind === 'editor' && <CommercialEditor target={dialog.target} detail={detail} onClose={close} onTrashed={() => navigate('/accounts', { replace: true })}/>}
    {dialog?.kind === 'postpone' && <PostponeTaskDialog task={dialog.task} onClose={close}/>}
    {dialog?.kind === 'task' && <BusinessTaskDialog business={business} onClose={close}/>}
    {dialog?.kind === 'responsible' && <ChangeResponsibleDialog detail={detail} onClose={close}/>}
    {dialog?.kind === 'not_exists' && <ReasonDialog title="Avisar que no existe" description={`${account.nombre} ${account.code} · Un admin lo revisa y decide si lo archiva. El negocio no cambia mientras tanto.`} label="¿Qué viste? (opcional)" placeholder="Ej.: cerró, la dirección es un terreno" confirmLabel="Avisar" successMessage="Aviso enviado al admin" run={note => saveBusinessVerification({ action: 'report_not_exists', accountId: id, ...(note ? { note } : {}) })} onClose={close}/>}
    {dialog?.kind === 'dnc' && <ReasonDialog title="Pidió no ser contactado" description={`${account.nombre} ${account.code} · No se le van a poder mandar mensajes ni registrar comunicaciones, y se cancelan sus tareas pendientes. Solo un admin puede quitar esta marca.`} label="¿Qué dijo?" required confirmLabel="Marcar No contactar" successMessage="Marcado No contactar" run={reason => saveCommercial({ action: 'dnc_record', accountId: id, reason })} onClose={close}/>}
    {dialog?.kind === 'dnc_clear' && <ReasonDialog title="Quitar «No contactar»" description={`${account.nombre} ${account.code} · Se van a poder volver a mandar mensajes y registrar comunicaciones. Las tareas que se cancelaron no vuelven. Queda en la historia con el motivo.`} label="¿Por qué se quita?" required confirmLabel="Quitar «No contactar»" successMessage="Se quitó «No contactar»" run={reason => saveCommercial({ action: 'dnc_clear', accountId: id, reason })} onClose={close}/>}
    {dialog?.kind === 'refer' && <ReferDialog accountId={id} name={account.nombre} code={account.code} onClose={close} onHandedOver={admin ? undefined : () => navigate('/accounts', { replace: true })}/>}
    {dialog?.kind === 'referral' && <ReferralAdminDialog accountId={id} name={account.nombre} code={account.code} mode={dialog.mode} action={dialog.action} onClose={close}/>}
  </>;
  // Smoke 3 m8: the dialogs keep the same place in the tree in both layouts, so crossing the breakpoint does not reset an open composer.
  if (phone) return <><BusinessMobileRecord model={model}/>{dialogs}</>;
  const subtitle = [account.ciudad, ...account.classifications.slice(0, 1).flatMap(c => [c.tipo, c.subtipo]).filter(Boolean)].filter(Boolean).join(' · ');
  return <><main className={styles.page}>
    <Link to={listReturnPath()} state={LIST_RETURN_STATE} className={styles.back}><ChevronLeft size={16} aria-hidden="true"/>{admin ? VOCAB.businesses : VOCAB.myBusinesses}</Link>
    <section className={styles.head}>
      <div className={styles.headTop}>
        <div className={styles.headTitle}>
          <div className={styles.titleRow}><h1>{account.nombre} <span className={styles.code}>{account.code}</span></h1>
            <BusinessStatusMenu target={{ ...business, status: account.status }} admin={admin} readOnly={!own} users={detail.users} responsibleEmail={account.assignedUserEmail}/><RecordFlags account={account}/></div>
          <p className={styles.muted}>{subtitle}{subtitle ? ' · ' : ''}{account.responsibleName ? <>A cargo de <b className={styles.strong}>{account.responsibleName}</b></> : account.responsibleIsAdmin ? 'A cargo del admin' : account.hasResponsible ? 'A cargo de otro vendedor' : 'Sin responsable'}</p>
        </div>
        <RecordActionsMenu actions={menu} archived={!!account.archivedAt}/>
      </div>
      {!model.archivedReadOnly && !model.foreign && <div className={styles.actions}>
        <div className={styles.channelRow}><ChannelButtons state={channelState} add={channelAdd} onAdd={addChannel} onChannel={openChannel}/></div>
        <RecordPrimaryActions registerReason={model.registerReason} noteReason={model.noteReason} onRegister={model.openRegister} onNote={model.openNote} onTask={model.openNewTask} taskReason={own ? '' : lockedReason || 'Solo su responsable o un admin puede cargar tareas en este negocio.'}/>
      </div>}
      <RecordBanners detail={detail} dncSince={dncDay} mergedFromCode={mergedFromCode}/>
      <NextTask tasks={detail.nextTasks} today={model.today} onDone={model.completeTask} onPostpone={model.postpone} onMore={model.showTasks} doneBusy={model.completing} postponeReason={model.postponeReason} doneReason={own ? '' : lockedReason}/>
    </section>
    <div className={styles.columns}>
      <BusinessTimeline accountId={id} onLoaded={onTimelineLoaded} canWrite={own && (admin || (!account.doNotContact && !account.archivedAt))}/>
      <div className={styles.side}>
        <BusinessDataPanel detail={detail} actions={{ onEditAccount: model.editAccount, onEditContact: model.editContact, onVerify: model.verify, verifying: model.verifying }}/>
        <BusinessTasksPanel accountId={id} admin={admin} canCreate={own} onNewTask={model.openNewTask} onPostpone={model.openPostponeWork}/>
        <ResponsibleCard detail={detail} onChange={model.menu.onChangeResponsible}/>
      </div>
    </div>
  </main>{dialogs}</>;
}
