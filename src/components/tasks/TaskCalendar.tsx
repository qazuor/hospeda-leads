import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../Button';
import { CrmDialog } from '../ui/CrmDialog';
import type { WorkTask } from '../../endpoints/work.schema';
import { localDay } from '../../helpers/workDates';
import { shortDay } from '../../helpers/businessRecord';
import { calendarCells, calendarChipText, monthRange } from '../../helpers/taskView';
import { TaskBusinessLine, TaskLabels } from './TaskList';
import styles from './Tasks.module.css';

const WEEK = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
/** Tasks shown inside a day cell before «+N». */
export const DAY_LIMIT = 3;

/** Tone of a calendar chip: overdue (pending before today), automatic, done or plain. */
export function chipTone({ task, today }: { task: WorkTask; today: string }): 'late' | 'auto' | 'done' | 'plain' {
  if (task.status !== 'pending') return 'done';
  if (task.dueDate < today) return 'late';
  return task.automatic ? 'auto' : 'plain';
}

/**
 * Calendar view of «Mis tareas» (spec 111 §Mis tareas, tablero 10): a Monday–Sunday month, up to {@link DAY_LIMIT} tasks per day
 * («{título corto} · {negocio corto} H{id}») and «+N», colours for Vencida and Automática. Tapping a day opens its detail with «Agregar tarea».
 */
export function TaskCalendar({ month, from, to, tasks, admin, busy, onDone, onPostpone, onAdd }: { month: string; from?: string; to?: string; tasks: WorkTask[]; admin: boolean; busy: string | null; onDone: (task: WorkTask) => void; onPostpone: (task: WorkTask) => void; onAdd: (day: string) => void }) {
  const today = localDay();
  const range = from && to ? { from, to } : monthRange({ month });
  const [open, setOpen] = React.useState<string | null>(null);
  const byDay = React.useMemo(() => { const map = new Map<string, WorkTask[]>(); for (const task of tasks) map.set(task.dueDate, [...(map.get(task.dueDate) ?? []), task]); return map; }, [tasks]);
  const dayTasks = open ? byDay.get(open) ?? [] : [];
  return <>
    <div className={styles.calendar} role="grid" aria-label="Calendario de tareas">
      <div className={styles.calWeek} role="row">{WEEK.map(day => <span key={day} role="columnheader">{day}</span>)}</div>
      <div className={styles.calGrid}>{calendarCells({ ...range, month, today }).map(cell => { const items = byDay.get(cell.day) ?? [];
        return <button key={cell.day} type="button" role="gridcell" className={`${styles.calDay} ${cell.inMonth ? '' : styles.calOut} ${cell.today ? styles.calToday : ''}`} aria-label={`${shortDay({ day: cell.day })}: ${items.length ? `${items.length} tarea${items.length === 1 ? '' : 's'}` : 'sin tareas'}`} onClick={() => setOpen(cell.day)}>
          <span className={styles.calNum}>{Number(cell.day.slice(8))}</span>
          {items.slice(0, DAY_LIMIT).map(task => <span key={task.id} className={styles.calChip} data-tone={chipTone({ task, today })}>{calendarChipText(task)}</span>)}
          {items.length > DAY_LIMIT && <span className={styles.calMore}>+{items.length - DAY_LIMIT}</span>}
        </button>; })}</div>
    </div>
    <div className={styles.legend}><span className={styles.calChip} data-tone="plain">Tarea</span><span className={styles.calChip} data-tone="late">Vencida</span><span className={styles.calChip} data-tone="auto">Automática</span><span className={styles.muted}>Tocá un día para ver el detalle o agregar una tarea</span></div>
    {open && <CrmDialog opened onClose={() => setOpen(null)} title={open === today ? `Hoy · ${shortDay({ day: open })}` : shortDay({ day: open })}>
      {dayTasks.length ? <ul className={styles.list}>{dayTasks.map(task => { const mayClose = (admin || task.mine) && task.status === 'pending';
        return <li key={task.id} className={`${styles.row} ${task.status !== 'pending' ? styles.doneRow : ''}`}>
          <div className={styles.rowMain}><div className={styles.rowTop}><b>{task.title}</b><TaskLabels task={task} showAssignee={admin}/></div><TaskBusinessLine task={task}/></div>
          {task.status !== 'pending' ? <span className={styles.due}>Hecha</span> : mayClose && <div className={styles.rowActions}>
            <Button size="sm" variant="ghost" onClick={() => { setOpen(null); onPostpone(task); }}>Posponer</Button>
            <Button size="sm" variant="outline" disabled={busy !== null} disabledReason="Estamos guardando otra tarea. Esperá un momento." onClick={() => onDone(task)}>{busy === task.id ? 'Guardando…' : 'Hecha'}</Button>
          </div>}
        </li>; })}</ul> : <p className={styles.muted}>No hay tareas para este día.</p>}
      <div className={styles.dialogFoot}><Button variant="outline" onClick={() => setOpen(null)}>Cerrar</Button>
        {open >= today && <Button onClick={() => { const day = open; setOpen(null); onAdd(day); }}><Plus size={16} aria-hidden="true"/>Agregar tarea</Button>}</div>
    </CrmDialog>}
  </>;
}
