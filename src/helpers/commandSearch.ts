import {addDaysTo} from './businessWorkflow';
import {pluralWord} from '../content/vocabulary';

/**
 * Spec 111 (D14, §Ctrl+K): the task summary shown under each business of the palette, from its pending tasks. Days are Argentine
 * calendar days (`YYYY-MM-DD`).
 */

const weekdays=['dom','lun','mar','mié','jue','vie','sáb'] as const;

/** «hoy», «mañana» or «vie 4/12». */
export function shortDayLabel({day,today}:{day:string;today:string}):string {
 if(day===today)return 'hoy';
 if(day===addDaysTo(today,1))return 'mañana';
 const date=new Date(`${day}T12:00:00Z`);
 return `${weekdays[date.getUTCDay()]} ${date.getUTCDate()}/${date.getUTCMonth()+1}`;
}

/** «2 tareas pendientes · próxima hoy», «1 tarea pendiente · vencida desde lun 30/11», «Sin tareas». */
export function taskSummary({pendingTasks,nextTaskDate,today}:{pendingTasks:number;nextTaskDate:string|null;today:string}):string {
 if(pendingTasks<=0||!nextTaskDate)return 'Sin tareas';
 const count=`${pendingTasks} ${pluralWord(pendingTasks,'tarea pendiente','tareas pendientes')}`;
 return nextTaskDate<today?`${count} · vencida desde ${shortDayLabel({day:nextTaskDate,today})}`:`${count} · próxima ${shortDayLabel({day:nextTaskDate,today})}`;
}

/** A query that is a business code: «H1042», «h1042» or «1042». Returns the id or null. */
export function businessCodeQuery({q}:{q:string}):string|null {
 const match=/^h?([1-9]\d{0,17})$/i.exec(q.trim());
 return match?match[1]!:null;
}
