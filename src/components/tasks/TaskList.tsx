import { Link } from 'react-router-dom';
import { Button } from '../Button';
import { CrmTag } from '../BusinessStatusChip';
import type { WorkTask } from '../../endpoints/work.schema';
import { localDay } from '../../helpers/workDates';
import { shortDay } from '../../helpers/businessRecord';
import { groupTasks, taskDueLabel, taskGroupTitle } from '../../helpers/taskView';
import styles from './Tasks.module.css';

/** Who has someone else's task, for a seller (the server never sends her other people's names). */
export const otherAssigneeLabel = ({ task }: { task: Pick<WorkTask, 'mine' | 'assigneeKind'> }): string | null => task.mine ? null : task.assigneeKind === 'admin' ? 'La tiene el admin' : task.assigneeKind === 'seller' ? 'La tiene otro vendedor' : null;

/** Labels of a task: «Del admin» (never the admin's name), «Automática» and who has someone else's task (the name only for an admin). */
export function TaskLabels({ task, showAssignee }: { task: WorkTask; showAssignee: boolean }) {
  return <>
    {task.fromAdmin && <span className={styles.label} data-tone="admin">Del admin</span>}
    {task.automatic && <span className={styles.label} data-tone="auto">Automática</span>}
    {showAssignee && !task.mine && task.assigneeName && <span className={styles.label}>{task.assigneeName}</span>}
    {!showAssignee && otherAssigneeLabel({ task }) && <span className={styles.label}>{otherAssigneeLabel({ task })}</span>}
  </>;
}

/** Business line of a task: name with code, city and context, or «Tarea general». */
export function TaskBusinessLine({ task }: { task: WorkTask }) {
  const extra = [task.accountId ? task.city : null, task.context].filter(Boolean).join(' · ');
  return <p className={styles.taskSub}>
    {task.accountId ? task.canOpenAccount === false
      // Smoke 3 m11: a business the viewer cannot open is not a dead link; it leads to the screen where she can ask for it.
      ? <><span>{task.accountName}</span> <span className={styles.code}>{task.accountCode}</span> <Link to={`/accounts/${task.accountId}`} className={styles.code}>Pedir acceso</Link></>
      : <><Link to={`/accounts/${task.accountId}`}>{task.accountName}</Link> <span className={styles.code}>{task.accountCode}</span></> : <span>Tarea general</span>}
    {extra && <span className={styles.muted}> · {extra}</span>}
  </p>;
}

/** One pending row: title, business, labels, day, «Posponer» and «Hecha» (only for tasks the user may close). */
function PendingRow({ task, today, admin, busy, onDone, onPostpone }: { task: WorkTask; today: string; admin: boolean; busy: string | null; onDone: (task: WorkTask) => void; onPostpone: (task: WorkTask) => void }) {
  const mayClose = admin || task.mine;
  const late = task.bucket === 'overdue';
  return <li className={styles.row}>
    <div className={styles.rowMain}>
      <div className={styles.rowTop}><b>{task.title}</b><TaskLabels task={task} showAssignee={admin}/></div>
      <TaskBusinessLine task={task}/>
    </div>
    {(() => { const label = `${taskDueLabel({ dueDate: task.dueDate, today })}${task.dueAt ? ` · ${new Date(task.dueAt).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}` : ''}`;
      return mayClose ? <button type="button" className={`${styles.due} ${styles.dueButton} ${late ? styles.late : ''}`} aria-label={`${label}. Posponer`} onClick={() => onPostpone(task)}>{label}</button>
        : <span className={`${styles.due} ${late ? styles.late : ''}`}>{label}</span>; })()}
    {mayClose && <div className={styles.rowActions}>
      <Button size="sm" variant="ghost" className={styles.desktopOnly} onClick={() => onPostpone(task)}>Posponer</Button>
      <Button size="sm" variant="outline" disabled={busy !== null} disabledReason="Estamos guardando otra tarea. Esperá un momento." onClick={() => onDone(task)}>{busy === task.id ? 'Guardando…' : 'Hecha'}</Button>
    </div>}
  </li>;
}

/**
 * List view of «Mis tareas» (spec 111 §Mis tareas, tablero 9, M7): groups Vencidas, Hoy · {día}, Esta semana and Más adelante, or the done
 * tasks with their day and result. On phones «Posponer» moves to tapping the row's day chip.
 */
export function TaskList({ tasks, done, admin, busy, onDone, onPostpone }: { tasks: WorkTask[]; done: boolean; admin: boolean; busy: string | null; onDone: (task: WorkTask) => void; onPostpone: (task: WorkTask) => void }) {
  const today = localDay();
  if (done) return <ul className={styles.list}>{tasks.map(task => <li key={task.id} className={`${styles.row} ${styles.doneRow}`}>
    <div className={styles.rowMain}><div className={styles.rowTop}><b>{task.title}</b><TaskLabels task={task} showAssignee={admin}/></div><TaskBusinessLine task={task}/></div>
    <span className={styles.due}>{task.status === 'cancelled' ? 'Cancelada' : 'Hecha'}{task.completedAt ? ` · ${shortDay({ day: localDay(new Date(task.completedAt)) })}` : ''}</span>
  </li>)}</ul>;
  return <div className={styles.groups}>{groupTasks({ tasks }).map(({ group, tasks: rows }) => <section key={group} aria-label={taskGroupTitle({ group, today })}>
    <h2 className={styles.groupHead} data-group={group}>{taskGroupTitle({ group, today })} <CrmTag tone={group === 'overdue' ? 'late' : group === 'today' ? 'today' : 'plain'}>{rows.length}</CrmTag></h2>
    <ul className={styles.list}>{rows.map(task => <PendingRow key={task.id} task={task} today={today} admin={admin} busy={busy} onDone={onDone} onPostpone={onPostpone}/>)}</ul>
  </section>)}</div>;
}
