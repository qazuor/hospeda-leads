import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { AtSign, Instagram, MessageCircle, PenSquare, Phone } from 'lucide-react';
import { useMediaQuery } from '@mantine/hooks';
import { getInboxBusinesses } from '../endpoints/inbox.schema';
import { getHome } from '../endpoints/home_GET.schema';
import type { CommercialDetail } from '../endpoints/commercial.schema';
import { useAuth } from '../helpers/useAuth';
import { HOME_QUERY_KEY } from '../helpers/useNavigationBadges';
import { messagePreview } from '../helpers/homeView';
import { callablePhones, CallDialog } from '../components/business/BusinessRecordDialogs';
import { RegisterCommunicationDialog } from '../components/business/RegisterCommunicationDialog';
import { BusinessContactDialog } from '../components/BusinessContactDialog';
import { BusinessNoteDialog } from '../components/myBusinesses/BusinessNoteDialog';
import { NewTaskDialog } from '../components/tasks/NewTaskDialog';
import { PickBusinessComposer } from '../components/PickBusinessComposer';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { Button } from '../components/Button';
import { CrmEmptyState } from '../components/ui/CrmEmptyState';
import { InboxConversation, type ConversationAction } from '../components/inbox/InboxConversation';
import { InboxBusinessPanel } from '../components/inbox/InboxBusinessPanel';
import { inboxDateLabel, type InboxBusinessRow, type InboxChannel, type InboxPage } from '../components/inbox/inboxTypes';
import { mainPersonLabel, recordChannelState } from '../helpers/businessRecord';
import { formatTime, relativeAgo } from '../helpers/crmDates';
import styles from '../components/inbox/Inbox.module.css';

/** List filters of the Bandeja (URL `filter=`): all, unread, or one channel. */
export const inboxFilters = ['all', 'unread', 'whatsapp', 'social', 'email'] as const;
/** A list filter. */
export type InboxListFilter = (typeof inboxFilters)[number];
const FILTER_LABELS: Readonly<Record<InboxListFilter, string>> = { all: 'Todos', unread: 'Sin leer', whatsapp: 'WhatsApp', social: 'Instagram', email: 'Email' };
/** Request of a list filter: `unread` and `all` map to the server filter, a channel filter lists every business with that channel. */
export function inboxListQuery({ filter }: { filter: InboxListFilter }): { filter: 'all' | 'unread'; channel?: InboxChannel } {
  return filter === 'unread' ? { filter: 'unread' } : filter === 'all' ? { filter: 'all' } : { filter: 'all', channel: filter };
}
const parseFilter = (value: string | null): InboxListFilter => (inboxFilters as readonly string[]).includes(value ?? '') ? value as InboxListFilter : 'all';
/** Time of a list row: the hour today, «ayer», or the short day. */
export const rowWhen = (at: string): string => relativeAgo(at) === 'hoy' ? formatTime(at) : inboxDateLabel(at).toLowerCase();
const CHANNEL_ICON = { whatsapp: MessageCircle, social: Instagram, email: AtSign, call: Phone, other: MessageCircle } as const;

type Opened = { action: ConversationAction; detail: CommercialDetail } | { action: { kind: 'new_message' } };

/**
 * Bandeja (spec 111 D16, tableros 12, M9, M10) at `/inbox`: one row per business with a conversation, newest first, with its unread count;
 * filters Todos / Sin leer / WhatsApp / Instagram / Email; «Nuevo mensaje». Selecting a business (`?account=`) opens its conversation and,
 * on wide screens, the business panel. On phones the list and the conversation are separate screens driven by the URL (Back works).
 */
export default function InboxPage() {
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const selfEmail = authState.type === 'authenticated' ? authState.user.email : '';
  const phone = useMediaQuery('(max-width: 767px)', false, { getInitialValueInEffect: false });
  const wide = useMediaQuery('(min-width: 1200px)', true, { getInitialValueInEffect: false });
  const [params, setParams] = useSearchParams();
  const accountId = params.get('account');
  const filter = parseFilter(params.get('filter'));
  const scope = admin && params.get('scope') === 'all' ? 'all' : 'mine';
  const request = inboxListQuery({ filter });
  const list = useInfiniteQuery({
    queryKey: ['inbox', 'businesses', filter, scope],
    queryFn: ({ pageParam }) => getInboxBusinesses({ ...request, scope: admin ? scope : undefined, cursor: pageParam, limit: 40 }) as Promise<InboxPage<InboxBusinessRow>>,
    initialPageParam: undefined as string | undefined, getNextPageParam: last => last.nextCursor ?? undefined,
  });
  const home = useQuery({ queryKey: HOME_QUERY_KEY, queryFn: ({ signal }) => getHome({ signal }), staleTime: 60_000 });
  const rows = React.useMemo(() => list.data?.pages.flatMap(page => page.rows) ?? [], [list.data]);
  const [opened, setOpened] = React.useState<Opened | null>(null);
  const set = (changes: Record<string, string | null>, replace = false) => { const next = new URLSearchParams(params); for (const [key, value] of Object.entries(changes)) { if (value === null) next.delete(key); else next.set(key, value); } setParams(next, { replace }); };
  const onAction = (action: ConversationAction, detail: CommercialDetail) => setOpened({ action, detail });
  const unread = home.data?.shortcuts.replied ?? 0;
  const close = () => setOpened(null);
  const showList = !phone || !accountId;
  return <main className={`${styles.page} ${phone && accountId ? styles.pageConversation : ''}`}>
    {showList && <header className={styles.top}>
      <div><h1>Bandeja</h1><p className={styles.muted}>Todos tus mensajes, lo más nuevo arriba</p></div>
      <div className={styles.topActions}>
        {admin && <Link to="/inbound" className={styles.adminLink}>Mensajes sin asociar</Link>}
        <Button onClick={() => setOpened({ action: { kind: 'new_message' } })}><PenSquare size={16} aria-hidden="true"/>Nuevo mensaje</Button>
      </div>
    </header>}
    <section className={styles.layout} data-open={accountId ? 'true' : undefined}>
      {showList && <div className={styles.list}>
        <div className={styles.filters}>
          <div className={styles.chips} role="group" aria-label="Filtro">{inboxFilters.map(value => <button key={value} type="button" className={styles.chip} aria-pressed={filter === value} onClick={() => set({ filter: value === 'all' ? null : value }, true)}>{FILTER_LABELS[value]}{value === 'unread' && unread > 0 && <span>{unread}</span>}</button>)}</div>
          {admin && <div className={styles.chips} role="group" aria-label="Responsable"><button type="button" className={styles.chip} aria-pressed={scope === 'mine'} onClick={() => set({ scope: null }, true)}>Mis negocios</button><button type="button" className={styles.chip} aria-pressed={scope === 'all'} onClick={() => set({ scope: 'all' }, true)}>Todos</button></div>}
        </div>
        {list.isPending ? <div className={styles.skeleton} role="status" aria-label="Cargando negocios"><i/><i/><i/></div>
          : list.error && !list.data ? <QueryErrorNotice error={list.error} onRetry={() => void list.refetch()} busy={list.isFetching} label="Reintentar bandeja"/>
          : !rows.length ? <CrmEmptyState>{filter === 'unread' ? 'No tenés mensajes sin leer.' : 'No hay mensajes todavía.'}</CrmEmptyState>
          : <ul className={styles.rows}>{rows.map(row => { const Icon = CHANNEL_ICON[row.lastChannel] ?? MessageCircle;
            return <li key={row.accountId}><button type="button" className={`${styles.row} ${accountId === row.accountId ? styles.rowOn : ''}`} aria-current={accountId === row.accountId ? 'true' : undefined} onClick={() => set({ account: row.accountId })}>
              <span className={styles.channel} data-channel={row.lastChannel}><Icon size={18} aria-hidden="true"/></span>
              <span className={styles.rowBody}><span className={styles.rowTop}><b>{row.accountName}</b><span className={styles.when}>{rowWhen(row.lastActivityAt)}</span></span>
                <span className={`${styles.preview} ${row.unreadCount ? styles.previewUnread : ''}`}>{messagePreview({ text: row.lastPreview, outgoing: row.lastDirection === 'out' })}</span></span>
              {row.unreadCount > 0 && <span className={styles.unread} aria-label={`${row.unreadCount} sin leer`}>{row.unreadCount}</span>}
            </button></li>; })}</ul>}
        {list.hasNextPage && <Button variant="outline" size="sm" disabled={list.isFetchingNextPage} disabledReason="Estamos cargando más negocios." onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}</Button>}
        {list.isFetchNextPageError && <p role="alert">No pudimos cargar más negocios. Probá de nuevo con «Cargar más».</p>}
      </div>}
      {(!phone || accountId) && <div className={styles.detail}>
        {accountId ? <InboxConversation key={accountId} accountId={accountId} phone={phone} onBack={() => set({ account: null })} onAction={onAction}/> : <CrmEmptyState>Elegí un negocio para ver la conversación.</CrmEmptyState>}
      </div>}
      {wide && !phone && accountId && <InboxBusinessPanel key={accountId} accountId={accountId} onAction={onAction}/>}
    </section>
    {opened?.action.kind === 'new_message' && <PickBusinessComposer admin={admin} onClose={close}/>}
    {opened && 'detail' in opened && (() => { const { action, detail } = opened, account = detail.account, business = { id: String(account.id), code: account.code, name: account.nombre };
      if (action.kind === 'register') { const channels = recordChannelState({ account, contacts: detail.contacts }); return <RegisterCommunicationDialog target={{ ...business, person: mainPersonLabel({ contacts: detail.contacts }), status: account.status, verified: account.verified, noAnswerStreak: account.noAnswerStreak }} openedFrom={action.openedFrom} phoneless={!!channels.whatsapp && !!channels.call} instagram={!channels.instagram} onClose={close}/>; }
      if (action.kind === 'note') return <BusinessNoteDialog target={business} onClose={close}/>;
      if (action.kind === 'task') return <NewTaskDialog admin={admin} selfEmail={selfEmail} users={[]} initialBusiness={business} onClose={close}/>;
      if (action.kind === 'call') return <CallDialog name={account.nombre} code={account.code} phones={callablePhones({ account, contacts: detail.contacts })} onClose={close} onRegister={() => setOpened({ action: { kind: 'register', openedFrom: 'call' }, detail })}/>;
      return <BusinessContactDialog detail={detail} initialChannel={action.channel} onClose={close}/>; })()}
  </main>;
}
