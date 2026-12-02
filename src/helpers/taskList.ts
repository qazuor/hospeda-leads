import {addDaysTo} from './businessWorkflow';

/**
 * Spec 111 (D15, §Mis tareas): pure rules of the task list and calendar. Days are Argentine calendar days (`YYYY-MM-DD`, from
 * `localDay`); weeks run Monday to Sunday.
 */

/** List groups, in screen order: Vencidas, Hoy, Esta semana (until Sunday), Más adelante. */
export const taskBuckets=['overdue','today','this_week','later'] as const;
/** A list group. */
export type TaskBucket=(typeof taskBuckets)[number];

/** ISO weekday of a day: 1 = Monday … 7 = Sunday. */
export const isoWeekday=({day}:{day:string}):number=>{const weekday=new Date(`${day}T12:00:00Z`).getUTCDay();return weekday===0?7:weekday;};

/** The Sunday that closes the week of `day` (the same day when it is a Sunday). */
export const weekEnd=({day}:{day:string}):string=>addDaysTo(day,7-isoWeekday({day}));

/**
 * Group of a pending task. A timed task whose hour already passed today is overdue; `now` is only needed for that case.
 * Esta semana is tomorrow until Sunday; on a Sunday it is empty.
 */
export function taskBucketFor({dueDate,dueAt=null,today,now}:{dueDate:string;dueAt?:Date|null;today:string;now?:Date}):TaskBucket {
 if(dueDate<today||(dueDate===today&&dueAt&&now&&dueAt<now))return 'overdue';
 if(dueDate===today)return 'today';
 return dueDate<=weekEnd({day:today})?'this_week':'later';
}

/** First and last day of the calendar grid of a month (`YYYY-MM`): whole Monday–Sunday weeks covering the month. */
export function monthGrid({month}:{month:string}):{from:string;to:string} {
 const first=`${month}-01`,next=new Date(`${first}T12:00:00Z`);next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);
 const last=next.toISOString().slice(0,10);
 return {from:addDaysTo(first,1-isoWeekday({day:first})),to:weekEnd({day:last})};
}

/** Month names for the task context («no le interesaba en marzo»). */
const monthNames=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'] as const;

/**
 * Context line of a task (§Mis tareas): why an automatic task exists. Never names an admin. Manual tasks have no context.
 * - `next_contact` with a no-answer streak: «no atendió N veces» (or «no atendió» once).
 * - `sold_followup`: «se creó sola al marcarlo vendido».
 * - `retake`: «no le interesaba en {mes}», the month the task was created (Argentina).
 */
export function taskContext({kind,noAnswerStreak,createdDay}:{kind:'manual'|'next_contact'|'retake'|'sold_followup';noAnswerStreak:number;createdDay:string}):string|null {
 if(kind==='sold_followup')return 'se creó sola al marcarlo vendido';
 if(kind==='retake')return `no le interesaba en ${monthNames[Number(createdDay.slice(5,7))-1]??''}`.trim();
 if(kind==='next_contact'&&noAnswerStreak>0)return noAnswerStreak===1?'no atendió':`no atendió ${noAnswerStreak} veces`;
 return null;
}

/** «Posponer» reasons (chips of the dialog). */
export const postponeReasons=['no_answer','asked_other_day','not_reached','other'] as const;
/** A postpone reason code (`crm_task_postponements.reason_code`). */
export type PostponeReason=(typeof postponeReasons)[number];
/** Chip labels. */
export const postponeReasonLabels:Readonly<Record<PostponeReason,string>>={no_answer:'No atendió',asked_other_day:'Me pidió otro día',not_reached:'No llegué',other:'Otro'};

/**
 * Validates a postponement (§Mis tareas, Posponer): «Otro» needs a text; a text, when written, has 3–300 characters; the new date is
 * today or later and after the current due date. Returns the error message or null.
 */
export function postponeError({reasonCode,reasonText,date,dueDate,today}:{reasonCode:PostponeReason;reasonText?:string|null;date:string;dueDate:string;today:string}):string|null {
 const text=reasonText?.trim()??'';
 if(reasonCode==='other'&&!text)return 'Elegí o escribí una razón.';
 if(text&&(text.length<3||text.length>300))return 'La razón tiene que tener entre 3 y 300 caracteres.';
 if(date<today)return 'Elegí hoy o una fecha posterior.';
 if(date<=dueDate)return 'Posponer mueve la tarea a una fecha posterior a la que tiene.';
 return null;
}
