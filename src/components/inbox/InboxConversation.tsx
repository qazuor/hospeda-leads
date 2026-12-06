import React from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, NotebookPen, PenLine, Plus } from 'lucide-react';
import { getInboxThread, getInboxThreads } from '../../endpoints/inbox.schema';
import { getCommercialDetail, type CommercialDetail } from '../../endpoints/commercial.schema';
import { useAuth } from '../../helpers/useAuth';
import { formatDay, formatTime } from '../../helpers/crmDates';
import { sentStatusLabel } from '../../helpers/communicationTimeline';
import { DNC_ACTION_REASON, mainPersonLabel, recordChannelState, type RecordChannel } from '../../helpers/businessRecord';
import { Button } from '../Button';
import { BusinessStatusChip } from '../BusinessStatusChip';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { MessageMediaCard } from '../MessageMediaCard';
import { CrmEmptyState } from '../ui/CrmEmptyState';
import { InboundMessageActions, INBOUND_REPLY_RESTRICTED, canWriteInbound } from '../InboundMessageActions';
import { AutoRegistrationVoidButton, canVoidAutoRegistration } from '../AutoRegistrationVoid';
import { ChannelButtons } from '../business/BusinessRecordParts';
import { inboxChannelLabel, inboxEventInbound, type InboxEvent, type InboxPage, type InboxThreadsResponse } from './inboxTypes';
import styles from './Inbox.module.css';

const PAGE_SIZE = 50;

/** What the Bandeja asks its host to open for the selected business. */
export type ConversationAction = { kind: 'register'; openedFrom: 'whatsapp' | 'call' | 'general' } | { kind: 'note' } | { kind: 'task' } | { kind: 'message'; channel: 'whatsapp' | 'instagram' | 'email' } | { kind: 'call' };

/** Why writing on this business is off for the viewer ('' = allowed): No contactar (sellers), archived or someone else's. */
export function conversationLockReason({ detail, admin }: { detail: CommercialDetail; admin: boolean }): string {
  if (detail.account.doNotContact && !admin) return DNC_ACTION_REASON;
  if (!detail.canModify) return detail.account.archivedAt ? 'El negocio está archivado. Solo un admin puede registrar o editar.' : 'Solo su responsable o un admin puede registrar en este negocio.';
  return '';
}

/** Why «Nota» is off ('' = allowed). Owner decision N15: a note is not a contact, so No contactar does not lock it. */
export function conversationNoteLockReason({ detail }: { detail: CommercialDetail }): string {
  if (detail.canAddNote) return '';
  return detail.account.archivedAt ? 'El negocio está archivado. Solo un admin puede registrar o editar.' : 'Solo su responsable o un admin puede agregar notas en este negocio.';
}

/** Person and address of a conversation header: the newest incoming message that names someone, else the main person of the business. */
export function conversationPerson({ events, detail }: { events: readonly InboxEvent[]; detail?: CommercialDetail }): { person: string | null; address: string | null; channel: InboxEvent['channel'] | null } {
  const inbound = [...events].reverse().find(event => event.kind === 'in' && (event.fromName || event.fromAddress));
  const last = events.at(-1);
  return { person: inbound?.fromName || (detail ? mainPersonLabel({ contacts: detail.contacts }) : null), address: inbound?.fromAddress || null, channel: last?.channel ?? null };
}

/**
 * Conversation of one business in the Bandeja (spec 111 D16, tableros 12, M10): header with business, person, channel and «Abrir ficha»;
 * the messages of every channel in order (pages newest-first, rendered oldest-first); the inbound actions (reply by email, register,
 * dismiss) and «Responder por» with the business channels, which open the regular composer. Opening it marks the business read. On phones it
 * also shows the status and the «Registrar / Nota / Tarea» bar (M10).
 */
export function InboxConversation({ accountId, phone, onBack, onAction }: { accountId: string; phone: boolean; onBack: () => void; onAction: (action: ConversationAction, detail: CommercialDetail) => void }) {
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const userEmail = authState.type === 'authenticated' ? authState.user.email : '';
  // `inbox_threads` marks the business read for the viewer and returns its name even when it is not in the loaded list page.
  const threads = useQuery({ queryKey: ['inbox', 'threads', accountId], queryFn: () => getInboxThreads({ accountId }) as Promise<InboxThreadsResponse> });
  const detail = useQuery({ queryKey: ['commercial-detail', accountId], queryFn: ({ signal }) => getCommercialDetail(accountId, { signal }) });
  const messages = useInfiniteQuery({
    queryKey: ['inbox', 'thread', accountId, 'all'],
    queryFn: ({ pageParam }) => getInboxThread({ accountId, cursor: pageParam, limit: PAGE_SIZE }) as Promise<InboxPage<InboxEvent>>,
    initialPageParam: undefined as string | undefined, getNextPageParam: last => last.nextCursor ?? undefined,
  });
  const end = React.useRef<HTMLDivElement | null>(null);
  const loaded = React.useMemo(() => messages.data?.pages.flatMap(page => page.rows) ?? [], [messages.data]);
  const events = React.useMemo(() => [...loaded].reverse(), [loaded]);
  const firstPageCount = messages.data?.pages[0]?.rows.length ?? 0;
  React.useEffect(() => { if (firstPageCount) end.current?.scrollIntoView?.({ block: 'end' }); }, [firstPageCount, accountId]);
  const name = threads.data?.accountName ?? detail.data?.account.nombre ?? '';
  const { person, address, channel } = conversationPerson({ events, detail: detail.data });
  const canWrite = canWriteInbound({ admin, userEmail, detail: detail.data });
  const lock = detail.data ? conversationLockReason({ detail: detail.data, admin }) : 'Estamos cargando el negocio.';
  const noteLock = detail.data ? conversationNoteLockReason({ detail: detail.data }) : 'Estamos cargando el negocio.';
  const channelState = detail.data ? Object.fromEntries(Object.entries(recordChannelState({ account: detail.data.account, contacts: detail.data.contacts })).map(([key, reason]) => [key, detail.data.account.doNotContact ? DNC_ACTION_REASON : lock || reason])) as Record<RecordChannel, string> : { whatsapp: lock, call: lock, instagram: lock, email: lock };
  const replyStatus = (messageId: string) => loaded.find(event => event.kind === 'out' && event.id === messageId)?.status;
  const act = (action: ConversationAction) => { if (detail.data) onAction(action, detail.data); };
  const actions = (event: InboxEvent) => {
    if (event.voided) return null;
    if (event.kind === 'out') return event.autoRegistrationId && canVoidAutoRegistration({ readOnly: false, canWrite, admin, userEmail, registrationId: event.autoRegistrationId, registrationUserEmail: event.autoRegistrationUserEmail, status: event.status }) ? <div className={styles.messageActions}><AutoRegistrationVoidButton registrationId={event.autoRegistrationId}/></div> : null;
    if (event.dismissed) return null;
    const item = inboxEventInbound({ event });
    return <div className={styles.messageActions}>{item.canReply && item.replyRestricted && <p role="note">{INBOUND_REPLY_RESTRICTED}</p>}
      <InboundMessageActions item={item} canWrite={canWrite} replyStatus={replyStatus} registerLabel="Registrar comunicación" onRegister={() => act({ kind: 'register', openedFrom: event.channel === 'whatsapp' ? 'whatsapp' : event.channel === 'call' ? 'call' : 'general' })}/></div>;
  };
  const meta = (event: InboxEvent) => event.kind === 'out'
    ? `${event.isManualLog ? 'Registro' : 'Vos'} · ${inboxChannelLabel(event.channel, event.isInstagram)} · ${formatTime(event.at)}${event.isManualLog ? '' : ` · ${sentStatusLabel({ channel: event.channel, ownerEmail: event.ownerEmail ?? event.authorEmail ?? '', status: event.status, destinationDetail: event.destinationDetail, externalId: event.externalId, confirmationSource: event.confirmationSource ?? undefined }).toLowerCase()}`}`
    : `${inboxChannelLabel(event.channel, event.isInstagram)} · ${formatTime(event.at)}${event.dismissed ? ' · descartado' : event.voided ? ' · anulado' : ''}`;
  return <div className={styles.conversation}>
    <header className={styles.convHead}>
      {phone && <button type="button" className={styles.back} onClick={onBack} aria-label="Volver"><ArrowLeft size={20} aria-hidden="true"/></button>}
      <div className={styles.convTitle}>
        <h2>{name || 'Negocio'} {detail.data && <span className={styles.code}>{detail.data.account.code}</span>}</h2>
        <p>{[person, channel ? inboxChannelLabel(channel) : null, phone ? null : address].filter(Boolean).join(' · ') || 'Contacto no identificado'}</p>
      </div>
      <Button size="sm" variant="outline" asChild><Link to={`/accounts/${accountId}`}>{phone ? 'Ficha' : 'Abrir ficha'}</Link></Button>
    </header>
    {phone && detail.data && <div className={styles.phoneBar}>
      <BusinessStatusChip status={detail.data.account.status}/>
      <div className={styles.grow}/>
      <Button size="sm" disabled={!!lock} disabledReason={lock} onClick={() => act({ kind: 'register', openedFrom: 'general' })}><PenLine size={15} aria-hidden="true"/>Registrar</Button>
      <Button size="sm" variant="outline" disabled={!!noteLock} disabledReason={noteLock} onClick={() => act({ kind: 'note' })}><NotebookPen size={15} aria-hidden="true"/>Nota</Button>
      <Button size="sm" variant="outline" disabled={!!lock} disabledReason={lock} onClick={() => act({ kind: 'task' })}><Plus size={15} aria-hidden="true"/>Tarea</Button>
    </div>}
    {detail.error && <QueryErrorNotice error={detail.error} onRetry={() => void detail.refetch()} busy={detail.isFetching} label="Reintentar negocio"/>}
    <div className={styles.messages}>
      {messages.isPending ? <div className={styles.skeleton} role="status" aria-label="Cargando mensajes"><i/><i/><i/></div>
        : messages.error && !messages.data ? <QueryErrorNotice error={messages.error} onRetry={() => void messages.refetch()} busy={messages.isFetching} label="Reintentar mensajes"/>
        : !events.length ? <CrmEmptyState>No hay mensajes todavía.</CrmEmptyState>
        : <>
          {messages.hasNextPage && <Button size="sm" variant="outline" disabled={messages.isFetchingNextPage} disabledReason="Estamos cargando mensajes anteriores." onClick={() => void messages.fetchNextPage()}>{messages.isFetchingNextPage ? 'Cargando…' : 'Cargar anteriores'}</Button>}
          {messages.isFetchNextPageError && <p role="alert">No pudimos cargar los mensajes anteriores. Probá de nuevo con «Cargar anteriores».</p>}
          {events.map((event, index) => { const before = events[index - 1];
            return <React.Fragment key={`${event.kind}-${event.id}`}>
              {(!before || formatDay(before.at) !== formatDay(event.at)) && <div className={styles.day}>{formatDay(event.at)}</div>}
              <article className={`${styles.bubble} ${event.kind === 'out' ? styles.out : styles.in} ${event.dismissed || event.voided ? styles.muted : ''}`} data-kind={event.kind} data-channel={event.channel} data-manual={event.isManualLog || undefined}>
                <p>{event.text || event.summary || 'Sin contenido'}</p>
                <MessageMediaCard media={event.media} admin={admin} accountId={accountId} canWrite={canWrite && (admin || (!detail.data?.account.doNotContact && !detail.data?.account.archivedAt))}/>
                <small>{meta(event)}</small>
                {actions(event)}
              </article>
            </React.Fragment>; })}
          <div ref={end}/>
        </>}
    </div>
    <footer className={styles.composer}>
      <span className={styles.composerLabel}>Responder por</span>
      <div className={styles.composerChannels}><ChannelButtons state={channelState} variant="icon" onChannel={value => act(value === 'call' ? { kind: 'call' } : { kind: 'message', channel: value })}/></div>
      <small className={styles.muted}>Abre el mensaje con plantillas y material; no se manda nada hasta que lo confirmes.</small>
    </footer>
  </div>;
}
