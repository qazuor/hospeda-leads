import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../Button';
import { CrmTag } from '../BusinessStatusChip';
import { QueryErrorNotice } from '../QueryErrorNotice';
import { getWork, postWork, type WorkTask } from '../../endpoints/work.schema';
import { localDay } from '../../helpers/workDates';
import { shortDay } from '../../helpers/businessRecord';
import { AFTER_COMMUNICATION_KEYS } from './RegisterCommunicationDialog';
import styles from './Business.module.css';

/** Query key of the pending tasks of one business (shared by the banner and the Tareas tab). */
export const businessTasksKey = (accountId: string) => ['work', 'business', accountId, 'pending'] as const;
/** Loads the pending tasks of one business with their version token (needed by «Posponer»). */
export const loadBusinessTasks = (accountId: string) => getWork({ accountId, filter: 'pending' });

/** Day tag of a task: «Vencida», «Hoy» or «vie 4/12». */
export function taskDayTag({ dueDate, today }: { dueDate: string; today: string }): { tone: 'late' | 'today' | 'plain'; label: string } {
  if (dueDate < today) return { tone: 'late', label: 'Vencida' };
  if (dueDate === today) return { tone: 'today', label: 'Hoy' };
  return { tone: 'plain', label: shortDay({ day: dueDate }) };
}

/** Hook: «Hecha» of a task with loading state, double-submit guard and a retry toast. */
export function useCompleteTask() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = React.useState<string | null>(null);
  const complete = React.useCallback(async (task: { id: string; title: string; updatedAt?: Date | string }) => {
    if (busy) return; setBusy(task.id);
    try {
      await postWork({ action: 'task_status', id: task.id, status: 'completed', ...(task.updatedAt ? { expectedUpdatedAt: new Date(task.updatedAt).toISOString() } : {}) });
      toast.success('Tarea hecha', { description: task.title });
      await Promise.all(AFTER_COMMUNICATION_KEYS.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo marcar como hecha.', { action: { label: 'Reintentar', onClick: () => void complete(task) } });
    } finally { setBusy(null); }
  }, [busy, queryClient]);
  return { busy, complete };
}

/**
 * «Tareas» (spec 111 §Ficha): «Nueva tarea», pending tasks of the business with their day and labels («Automática», «Del admin»), «Hecha»
 * and «Cambiar fecha» for the tasks the user may close; done tasks folded. The admin is never named.
 */
export function BusinessTasksPanel({ accountId, admin, canCreate, onNewTask, onPostpone, compact = false }: { accountId: string; admin: boolean; canCreate: boolean; onNewTask: () => void; onPostpone: (task: WorkTask) => void; compact?: boolean }) {
  const pending = useQuery({ queryKey: businessTasksKey(accountId), queryFn: () => loadBusinessTasks(accountId) });
  const [showDone, setShowDone] = React.useState(false);
  const done = useQuery({ queryKey: ['work', 'business', accountId, 'done'], queryFn: () => getWork({ accountId, filter: 'done' }), enabled: showDone });
  const { busy, complete } = useCompleteTask();
  const today = localDay();
  const row = (task: WorkTask) => { const tag = taskDayTag({ dueDate: task.dueDate, today }), mayClose = admin || task.mine;
    return <li key={task.id} className={styles.taskRow}>
      <div className={styles.taskMain}><span className={styles.taskTop}><CrmTag tone={tag.tone}>{tag.label}</CrmTag><b>{task.title}</b></span>
        <span className={styles.taskMeta}>{[task.automatic ? 'Automática' : null, task.fromAdmin ? 'Del admin' : null, !task.mine ? 'Para otra persona' : null, task.context].filter(Boolean).join(' · ')}</span></div>
      {mayClose && <div className={styles.taskActions}>
        <Button size="sm" variant="ghost" onClick={() => onPostpone(task)}>Cambiar fecha</Button>
        <Button size="sm" variant="outline" disabled={busy === task.id} disabledReason="Estamos guardando." onClick={() => void complete(task)}>{busy === task.id ? 'Guardando…' : 'Hecha'}</Button>
      </div>}
    </li>; };
  const tasks = pending.data?.tasks ?? [];
  return <section id="tareas" className={compact ? styles.panelCompact : styles.card} aria-label="Tareas">
    <div className={styles.cardHead}>{!compact && <h2>Tareas</h2>}<div className={styles.grow}/>{canCreate && <Button size="sm" variant="outline" onClick={onNewTask}><Plus size={15} aria-hidden="true"/>Nueva tarea</Button>}</div>
    {pending.isPending ? <p className={styles.muted} role="status">Cargando tareas…</p>
      : pending.error ? <QueryErrorNotice error={pending.error} onRetry={() => void pending.refetch()} busy={pending.isFetching} label="Reintentar tareas"/>
      : tasks.length ? <ul className={styles.taskList}>{tasks.map(row)}</ul> : <p className={styles.empty}>No hay tareas pendientes para este negocio.</p>}
    <button type="button" className={styles.foldButton} aria-expanded={showDone} onClick={() => setShowDone(v => !v)}>{showDone ? <ChevronDown size={16} aria-hidden="true"/> : <ChevronRight size={16} aria-hidden="true"/>}Hechas</button>
    {showDone && (done.isPending ? <p className={styles.muted} role="status">Cargando…</p>
      : done.error ? <QueryErrorNotice error={done.error} onRetry={() => void done.refetch()} busy={done.isFetching} label="Reintentar"/>
      : done.data.tasks.length ? <ul className={styles.taskList}>{done.data.tasks.map(task => <li key={task.id} className={`${styles.taskRow} ${styles.taskDone}`}><div className={styles.taskMain}><span className={styles.taskTop}><b>{task.title}</b></span><span className={styles.taskMeta}>{task.result ?? 'Hecha'}{task.completedAt ? ` · ${shortDay({ day: localDay(new Date(task.completedAt)) })}` : ''}</span></div></li>)}</ul>
      : <p className={styles.empty}>Todavía no hay tareas hechas.</p>)}
  </section>;
}
