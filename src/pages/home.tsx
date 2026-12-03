import React from 'react';
import { AtSign, ClipboardList, Instagram, MessageCircle, PhoneCall, Plus, RotateCcw, Search, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '../components/Button';
import { CrmTag } from '../components/BusinessStatusChip';
import { NoticeList } from '../components/NoticeList';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { Skeleton } from '../components/Skeleton';
import { CrmEmptyState } from '../components/ui/CrmEmptyState';
import { VOCAB, plural } from '../content/vocabulary';
import { getHome, type HomeTask, type InboxBusinessRow } from '../endpoints/home_GET.schema';
import { postWork } from '../endpoints/work.schema';
import { openCommandPalette } from '../helpers/commandPalette';
import { crmSuccess } from '../helpers/crmFeedback';
import { greetingDate, HOME_AGENDA_TITLE, homeTaskTag, messagePreview, shortAgo, unreadText } from '../helpers/homeView';
import { useAuth } from '../helpers/useAuth';
import { useGuardedMutation } from '../helpers/useGuardedMutation';
import { HOME_QUERY_KEY } from '../helpers/useNavigationBadges';
import styles from './home.module.css';

const taskIcon = (task: HomeTask) => !task.account ? ClipboardList : task.kind === 'retake' ? RotateCcw : task.kind === 'sold_followup' ? Sparkles : task.kind === 'next_contact' ? PhoneCall : ClipboardList;
const channelIcon = (channel: string) => channel === 'whatsapp' ? MessageCircle : channel === 'instagram' ? Instagram : channel === 'email' ? AtSign : MessageCircle;

/** «Por dónde seguir»: shortcuts to chips of Mis negocios (desktop only). */
const SHORTCUTS = [
  { key: 'replied', label: 'Te respondieron' },
  { key: 'today', label: 'Para contactar hoy' },
  { key: 'never', label: 'Nunca contactados' },
  { key: 'interested', label: 'Interesados' },
] as const;

/** Inicio (spec 111 D17, tablero 1, M1): notices, «Tus números», «Para hoy y mañana» (tasks due up to tomorrow and latest messages per business), «Por dónde seguir». */
export default function HomePage() {
  const { authState } = useAuth();
  const queryClient = useQueryClient();
  const home = useQuery({ queryKey: HOME_QUERY_KEY, queryFn: ({ signal }) => getHome({ signal }), staleTime: 60_000 });
  const [doneId, setDoneId] = React.useState<string | null>(null);
  const done = useGuardedMutation({
    mutationFn: (task: HomeTask) => postWork({ action: 'task_status', id: task.id, status: 'completed' }),
    onMutate: task => setDoneId(task.id),
    onSuccess: async (_result, task) => { crmSuccess('Tarea hecha', undefined, task.title); await Promise.all([queryClient.invalidateQueries({ queryKey: HOME_QUERY_KEY }), queryClient.invalidateQueries({ queryKey: ['work'] }), queryClient.invalidateQueries({ queryKey: ['my-businesses'] })]); },
    onError: (error: Error) => toast.error(error.message || 'No se pudo marcar la tarea como hecha. Reintentá.'),
    onSettled: () => setDoneId(null),
  });
  const name = authState.type === 'authenticated' ? authState.user.displayName : '';
  const data = home.data;
  return <main className={styles.page}>
    <header className={styles.top}>
      <div><h1>Hola{name ? `, ${name}` : ''}</h1><p>{greetingDate()}</p></div>
      <div className={styles.topActions}>
        <button type="button" className={styles.kbar} onClick={() => openCommandPalette()} aria-label="Buscar un negocio"><Search size={18} aria-hidden="true"/>Buscar un negocio…<kbd>Ctrl K</kbd></button>
        <Button asChild><Link to="/accounts/new"><Plus size={18} aria-hidden="true"/>{VOCAB.addBusiness}</Link></Button>
      </div>
    </header>
    {home.error && !data ? <QueryErrorNotice error={home.error} onRetry={() => void home.refetch()} busy={home.isFetching} backTo="/accounts"/> : null}
    {data && <NoticeList notices={data.notices}/>}

    <section aria-labelledby="home-numbers" className={styles.section}>
      <div className={styles.sectionHead}><h2 id="home-numbers">Tus números</h2><p>Cómo venís esta semana</p></div>
      <div className={styles.stats}>
        <Stat label="Contactaste esta semana" value={data?.stats.contactedThisWeek} hint={data ? `${data.stats.contactedLastWeek} la semana pasada` : null}/>
        <Stat label="Interesados" value={data?.stats.interested} hint="esperando tu próximo paso" desktopOnly/>
        <Stat label="Clientes hoy" value={data?.stats.clients} hint={data?.stats.clientsPending ? `+${data.stats.clientsPending} pendiente${data.stats.clientsPending === 1 ? '' : 's'} de confirmar` : 'tus negocios que hoy son Cliente'} desktopOnly/>
        <Stat label="Tareas para hoy" value={data?.stats.tasksToday} hint={data?.stats.tasksOverdue ? plural(data.stats.tasksOverdue, 'vencida', 'vencidas') : null} late={!!data?.stats.tasksOverdue}/>
      </div>
    </section>

    <section aria-labelledby="home-today" className={styles.section}>
      <div className={styles.sectionHead}><h2 id="home-today">{HOME_AGENDA_TITLE}</h2><p>Tareas vencidas, de hoy y de mañana, y los mensajes que esperan tu respuesta</p></div>
      <div className={styles.grid2}>
        <section className={styles.card} aria-labelledby="home-tasks">
          <div className={styles.cardHead}><h3 id="home-tasks">Tareas</h3><Link to="/tasks">Ver todas</Link></div>
          {!data ? <ListSkeleton/> : data.tasks.length === 0 ? <CrmEmptyState>No tenés tareas vencidas, para hoy ni para mañana.</CrmEmptyState>
            : <ul className={styles.rows}>{data.tasks.map(task => { const Icon = taskIcon(task), tag = homeTaskTag({ bucket: task.bucket, dueDate: task.dueDate }); return <li key={task.id} className={styles.row}>
              <span className={styles.icon} data-kind={task.account ? task.kind : 'general'}><Icon size={18} aria-hidden="true"/></span>
              <div className={styles.rowBody}><div className={styles.rowTop}><b>{task.title}</b><CrmTag tone={tag.tone}>{tag.text}</CrmTag></div>
                {task.account ? <p><Link to={`/accounts/${task.account.id}`}>{task.account.name}</Link> <span className={styles.code}>{task.account.code}</span>{task.account.city ? ` · ${task.account.city}` : ''}</p> : <p className={styles.muted}>Tarea general, sin negocio</p>}</div>
              <Button size="sm" variant="outline" disabled={doneId !== null} disabledReason="Estamos guardando otra tarea. Esperá un momento." onClick={() => done.mutate(task)}>{doneId === task.id ? 'Guardando…' : 'Hecha'}</Button>
            </li>; })}</ul>}
        </section>
        <section className={styles.card} aria-labelledby="home-messages">
          <div className={styles.cardHead}><h3 id="home-messages">Últimos mensajes</h3><Link to="/inbox">Ir a la bandeja</Link></div>
          {!data ? <ListSkeleton/> : data.messages.length === 0 ? <CrmEmptyState>No hay mensajes todavía.</CrmEmptyState>
            : <ul className={styles.rows}>{data.messages.map(row => <MessageRow key={row.accountId} row={row}/>)}</ul>}
        </section>
      </div>
    </section>

    {data && <section className={`${styles.card} ${styles.desktopOnly}`} aria-labelledby="home-shortcuts">
      <div className={styles.cardHead}><h3 id="home-shortcuts">Por dónde seguir</h3><p className={styles.muted}>Atajos a tus negocios</p></div>
      <div className={styles.chips}>{SHORTCUTS.map(item => <Link key={item.key} className={styles.chip} to={`/accounts?chip=${item.key}`}>{item.label}<span>{data.shortcuts[item.key]}</span></Link>)}</div>
    </section>}
    <Link to="/accounts/new" className={styles.fab} aria-label={VOCAB.addBusiness}><Plus size={24} aria-hidden="true"/></Link>
  </main>;
}

/** One number of «Tus números». */
function Stat({ label, value, hint, late = false, desktopOnly = false }: { label: string; value: number | undefined; hint: string | null; late?: boolean; desktopOnly?: boolean }) {
  return <div className={`${styles.stat} ${desktopOnly ? styles.desktopOnly : ''}`}><span>{label}</span>{value === undefined ? <Skeleton className={styles.statSkeleton}/> : <b>{value}</b>}{hint && <small className={late ? styles.late : undefined}>{hint}</small>}</div>;
}

/** One business of «Últimos mensajes». */
function MessageRow({ row }: { row: InboxBusinessRow }) {
  const Icon = channelIcon(row.channel), unread = unreadText({ count: row.unreadCount });
  return <li className={styles.row}>
    <span className={styles.icon} data-channel={row.channel}><Icon size={18} aria-hidden="true"/></span>
    <Link className={styles.rowBody} to={`/inbox?account=${row.accountId}`}>
      <div className={styles.rowTop}><b>{row.name}</b><span className={styles.code}>{row.code}</span>{unread && <span className={styles.unread}>{unread}</span>}<span className={styles.when}>{shortAgo({ at: row.lastAt })}</span></div>
      <p className={unread ? undefined : styles.muted}>{messagePreview({ text: row.lastText, outgoing: row.lastOutgoing })}</p>
    </Link>
  </li>;
}

const ListSkeleton = () => <div className={styles.rows} aria-busy="true" aria-label="Cargando">{[0, 1, 2].map(index => <Skeleton key={index} className={styles.rowSkeleton}/>)}</div>;
