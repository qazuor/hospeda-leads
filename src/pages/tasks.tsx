import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, List, Plus } from 'lucide-react';
import { Button } from '../components/Button';
import { QueryErrorNotice } from '../components/QueryErrorNotice';
import { Skeleton } from '../components/Skeleton';
import { CrmEmptyState } from '../components/ui/CrmEmptyState';
import { CrmNativeSelect } from '../components/ui/CrmNativeSelect';
import { PostponeTaskDialog } from '../components/business/BusinessRecordDialogs';
import { useCompleteTask } from '../components/business/BusinessTasksPanel';
import { NewTaskDialog } from '../components/tasks/NewTaskDialog';
import { TaskCalendar } from '../components/tasks/TaskCalendar';
import { TaskList } from '../components/tasks/TaskList';
import { getWork, type WorkTask } from '../endpoints/work.schema';
import { useAuth } from '../helpers/useAuth';
import { localDay } from '../helpers/workDates';
import { monthTitle, parseTaskFilter, shiftMonth, taskFilterLabels, taskFilters, taskHeaderSummary, type TaskFilter } from '../helpers/taskView';
import styles from '../components/tasks/Tasks.module.css';

const EMPTY: Readonly<Record<TaskFilter, string>> = {
  pending: 'No tenés tareas pendientes. Cuando registres una comunicación con fecha, la tarea aparece acá.',
  with_business: 'No tenés tareas pendientes con negocio.',
  general: 'No tenés tareas generales pendientes.',
  done: 'Todavía no marcaste tareas como hechas.',
};

/**
 * «Mis tareas» (spec 111 D15, tableros 9–11, M7, M8) at `/tasks`: header with pending and overdue counts, «Lista | Calendario»
 * (`?view=calendar`, `?month=`), «Nueva tarea» and the filters Pendientes / Con negocio / Generales / Hechas (`?filter=`). An admin also
 * chooses whose tasks to see (`?responsible=`, default her own).
 */
export default function TasksPage() {
  const { authState } = useAuth();
  const admin = authState.type === 'authenticated' && authState.user.role === 'admin';
  const selfEmail = authState.type === 'authenticated' ? authState.user.email : '';
  const [params, setParams] = useSearchParams();
  const calendar = params.get('view') === 'calendar';
  const filter = parseTaskFilter(params.get('filter'));
  const today = localDay();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') ?? '') ? params.get('month')! : today.slice(0, 7);
  const responsible = admin ? params.get('responsible') ?? undefined : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const query = useQuery({
    queryKey: ['work', 'tasks', calendar ? 'calendar' : 'list', filter, calendar ? month : page, responsible ?? 'me'],
    queryFn: () => getWork({ view: calendar ? 'calendar' : 'list', filter, ...(calendar ? { month } : { page: String(page) }), ...(responsible ? { responsible } : {}) }),
    placeholderData: previous => previous,
  });
  const { busy, complete } = useCompleteTask();
  const [postpone, setPostpone] = React.useState<WorkTask | null>(null);
  const [newTask, setNewTask] = React.useState<{ date?: string } | null>(null);
  // «Nueva tarea» of the command palette arrives as `?new=1`: open the dialog once and drop the flag so Back does not reopen it.
  React.useEffect(() => { if (params.get('new') !== '1') return; setNewTask({}); const next = new URLSearchParams(params); next.delete('new'); setParams(next, { replace: true }); }, [params, setParams]);
  const set = (changes: Record<string, string | null>) => { const next = new URLSearchParams(params); for (const [key, value] of Object.entries(changes)) { if (value === null) next.delete(key); else next.set(key, value); } setParams(next, { replace: true }); };
  const data = query.data;
  const counts = data?.counts;
  const chipCount = (value: TaskFilter) => !counts ? null : value === 'pending' ? counts.pending : value === 'with_business' ? counts.withBusiness : value === 'general' ? counts.general : null;
  const onDone = (task: WorkTask) => void complete({ id: task.id, title: task.title, updatedAt: task.updatedAt });
  const pages = data && !calendar ? Math.ceil(data.total / data.pageSize) : 1;
  return <main className={styles.page}>
    <header className={styles.top}>
      <div><h1>Mis tareas</h1><p className={styles.subtitle}>{calendar ? monthTitle({ month }) : counts ? taskHeaderSummary({ pending: counts.pending, overdue: counts.overdue }) : ' '}</p></div>
      {calendar && <div className={styles.monthNav}>
        <Button size="icon-sm" variant="outline" aria-label="Mes anterior" onClick={() => set({ month: shiftMonth({ month, by: -1 }) })}><ChevronLeft size={16} aria-hidden="true"/></Button>
        <Button size="sm" variant="outline" onClick={() => set({ month: null })}>Hoy</Button>
        <Button size="icon-sm" variant="outline" aria-label="Mes siguiente" onClick={() => set({ month: shiftMonth({ month, by: 1 }) })}><ChevronRight size={16} aria-hidden="true"/></Button>
      </div>}
      <div className={styles.topActions}>
        <div className={styles.viewSwitch} role="group" aria-label="Vista">
          <button type="button" aria-pressed={!calendar} onClick={() => set({ view: null, month: null })}><List size={15} aria-hidden="true"/>Lista</button>
          <button type="button" aria-pressed={calendar} onClick={() => set({ view: 'calendar', page: null })}><CalendarDays size={15} aria-hidden="true"/>Calendario</button>
        </div>
        <Button className={styles.desktopOnly} onClick={() => setNewTask({})}><Plus size={16} aria-hidden="true"/>Nueva tarea</Button>
      </div>
    </header>
    <div className={styles.filters}>
      <div className={styles.chips} role="group" aria-label="Filtro">{taskFilters.map(value => { const count = chipCount(value);
        return <button key={value} type="button" className={styles.chip} aria-pressed={filter === value} onClick={() => set({ filter: value === 'pending' ? null : value, page: null })}>{taskFilterLabels[value]}{count !== null && <span>{count}</span>}</button>; })}</div>
      {admin && data && <label className={styles.responsible}>Responsable<CrmNativeSelect value={responsible ?? selfEmail} onChange={event => set({ responsible: event.target.value === selfEmail ? null : event.target.value, page: null })}>
        <option value={selfEmail}>Mis tareas</option><option value="all">Todas</option>
        {data.assignableUsers.filter(user => user.email !== selfEmail).map(user => <option key={user.email} value={user.email}>{user.displayName}</option>)}
      </CrmNativeSelect></label>}
    </div>
    {query.error && !data ? <QueryErrorNotice error={query.error} onRetry={() => void query.refetch()} busy={query.isFetching} label="Reintentar tareas"/>
      : !data ? <div className={styles.card} aria-busy="true" aria-label="Cargando tareas">{[0, 1, 2, 3].map(index => <Skeleton key={index} className={styles.rowSkeleton}/>)}</div>
      : calendar ? <section className={styles.card}><TaskCalendar month={data.month ?? month} from={data.from} to={data.to} tasks={data.tasks} admin={admin} busy={busy} onDone={onDone} onPostpone={setPostpone} onAdd={date => setNewTask({ date })}/>
        {data.truncated && <p className={styles.muted} role="status">Hay más tareas de las que entran en el calendario. Usá la lista para verlas todas.</p>}</section>
      : data.tasks.length === 0 ? <section className={styles.card}><CrmEmptyState>{EMPTY[filter]}</CrmEmptyState></section>
      : <section className={styles.card}><TaskList tasks={data.tasks} done={filter === 'done'} admin={admin} busy={busy} onDone={onDone} onPostpone={setPostpone}/>
        {pages > 1 && <div className={styles.pager}><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>Anterior</Button><span className={styles.muted}>Página {page} de {pages}</span><Button size="sm" variant="outline" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>Siguiente</Button></div>}</section>}
    <button type="button" className={styles.fab} aria-label="Nueva tarea" onClick={() => setNewTask({})}><Plus size={24} aria-hidden="true"/></button>
    {postpone && <PostponeTaskDialog task={postpone} onClose={() => setPostpone(null)}/>}
    {newTask && <NewTaskDialog admin={admin} selfEmail={selfEmail} users={data?.assignableUsers ?? []} initialDate={newTask.date} onClose={() => setNewTask(null)}/>}
  </main>;
}
