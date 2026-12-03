/**
 * Spec 111 §Mis tareas (D15): pure view rules of the task list, the calendar and «Nueva tarea». Client-safe: no runtime imports, so the
 * page never pulls server helpers (`taskList.ts` imports kysely through `businessWorkflow.ts`). Days are Argentine calendar days
 * (`YYYY-MM-DD`); weeks run Monday to Sunday.
 */

/** Adds `n` calendar days to a `YYYY-MM-DD` day. */
export function addDays({ day, n }: { day: string; n: number }): string {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}

/** ISO weekday of a day: 1 = Monday … 7 = Sunday. */
export const weekdayOf = ({ day }: { day: string }): number => { const w = new Date(`${day}T12:00:00Z`).getUTCDay(); return w === 0 ? 7 : w; };

const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;
const WEEKDAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const;
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'] as const;

/** Long weekday of a day («miércoles»), for the «Hoy · miércoles» group. */
export const longWeekday = ({ day }: { day: string }): string => WEEKDAYS_LONG[new Date(`${day}T12:00:00Z`).getUTCDay()];

/** «Diciembre 2026» for the calendar header. */
export function monthTitle({ month }: { month: string }): string {
  const name = MONTHS[Number(month.slice(5, 7)) - 1] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${month.slice(0, 4)}`;
}

/** The month before or after `month` (`YYYY-MM`). */
export function shiftMonth({ month, by }: { month: string; by: number }): string {
  const d = new Date(`${month}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7);
}

/**
 * Due day of a list row as the mockup writes it: «Ayer», «Hoy», «Mañana», the short weekday inside the current week («Jue 3») and
 * `dd/mm` further away («11/12»). Older overdue days read «dd/mm» too.
 */
export function taskDueLabel({ dueDate, today }: { dueDate: string; today: string }): string {
  if (dueDate === today) return 'Hoy';
  if (dueDate === addDays({ day: today, n: -1 })) return 'Ayer';
  if (dueDate === addDays({ day: today, n: 1 })) return 'Mañana';
  const d = new Date(`${dueDate}T12:00:00Z`);
  const sunday = addDays({ day: today, n: 7 - weekdayOf({ day: today }) });
  if (dueDate > today && dueDate <= sunday) return `${WEEKDAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()}`;
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** «Mis tareas» filters (URL `filter=`). */
export const taskFilters = ['pending', 'with_business', 'general', 'done'] as const;
/** A «Mis tareas» filter. */
export type TaskFilter = (typeof taskFilters)[number];
/** Label of each filter chip. */
export const taskFilterLabels: Readonly<Record<TaskFilter, string>> = { pending: 'Pendientes', with_business: 'Con negocio', general: 'Generales', done: 'Hechas' };
/** Reads the filter from the URL, defaulting to Pendientes. */
export const parseTaskFilter = (value: string | null): TaskFilter => (taskFilters as readonly string[]).includes(value ?? '') ? value as TaskFilter : 'pending';

/** List groups in screen order. */
export const taskGroupOrder = ['overdue', 'today', 'this_week', 'later'] as const;
/** A list group. */
export type TaskGroup = (typeof taskGroupOrder)[number];

/** Groups pending tasks by their server `bucket`, keeping the server order inside each group; empty groups are dropped. */
export function groupTasks<T extends { bucket: TaskGroup | null }>({ tasks }: { tasks: readonly T[] }): { group: TaskGroup; tasks: T[] }[] {
  return taskGroupOrder.map(group => ({ group, tasks: tasks.filter(task => (task.bucket ?? 'later') === group) })).filter(entry => entry.tasks.length > 0);
}

/** Title of a group: «Vencidas», «Hoy · miércoles», «Esta semana», «Más adelante». */
export function taskGroupTitle({ group, today }: { group: TaskGroup; today: string }): string {
  return group === 'overdue' ? 'Vencidas' : group === 'today' ? `Hoy · ${longWeekday({ day: today })}` : group === 'this_week' ? 'Esta semana' : 'Más adelante';
}

/** «8 pendientes · 1 vencida» of the header. */
export function taskHeaderSummary({ pending, overdue }: { pending: number; overdue: number }): string {
  const head = `${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}`;
  return overdue ? `${head} · ${overdue} ${overdue === 1 ? 'vencida' : 'vencidas'}` : head;
}

/** «¿Cuándo?» chips of Nueva tarea. */
export const whenChoices = ['today', 'tomorrow', 'in_1_week', 'pick'] as const;
/** A «¿Cuándo?» choice. */
export type WhenChoice = (typeof whenChoices)[number];
/** Screen label of each «¿Cuándo?» chip. */
export const whenChoiceLabels: Readonly<Record<WhenChoice, string>> = { today: 'Hoy', tomorrow: 'Mañana', in_1_week: 'En una semana', pick: 'Elegir fecha…' };
/** Day of a «¿Cuándo?» preset; `pick` returns null (the date field decides). */
export function whenDay({ choice, today }: { choice: WhenChoice; today: string }): string | null {
  return choice === 'today' ? today : choice === 'tomorrow' ? addDays({ day: today, n: 1 }) : choice === 'in_1_week' ? addDays({ day: today, n: 7 }) : null;
}

/** «¿Para cuándo?» chips of Posponer. */
export const postponeChoices = ['tomorrow', 'in_3_days', 'in_1_week', 'pick'] as const;
/** A «¿Para cuándo?» choice. */
export type PostponeChoice = (typeof postponeChoices)[number];
/** Screen label of each «¿Para cuándo?» chip. */
export const postponeChoiceLabels: Readonly<Record<PostponeChoice, string>> = { tomorrow: 'Mañana', in_3_days: 'En 3 días', in_1_week: 'En 1 semana', pick: 'Elegir…' };
/**
 * Day of a «¿Para cuándo?» preset, counted from today. The server requires a date after the current due day, so a preset that would not
 * move a future task forward counts from its due day instead.
 */
export function postponeDay({ choice, today, dueDate }: { choice: PostponeChoice; today: string; dueDate: string }): string | null {
  const n = choice === 'tomorrow' ? 1 : choice === 'in_3_days' ? 3 : choice === 'in_1_week' ? 7 : null;
  if (n === null) return null;
  const fromToday = addDays({ day: today, n });
  return fromToday > dueDate ? fromToday : addDays({ day: dueDate, n });
}

/**
 * Why «Posponer» is disabled, or '' when it can be sent (§Posponer): a reason is required («Otro» needs a text), a written text has
 * 3–300 characters, and the date is after the current due day and not before today.
 */
export function postponeBlocked({ reason, text, date, dueDate, today }: { reason: string | null; text: string; date: string | null; dueDate: string; today: string }): string {
  const typed = text.trim();
  if (!reason || (reason === 'other' && !typed)) return 'Elegí o escribí una razón';
  if (typed && (typed.length < 3 || typed.length > 300)) return 'La razón tiene que tener entre 3 y 300 caracteres';
  if (!date) return 'Elegí para cuándo';
  if (date < today || date <= dueDate) return 'Elegí una fecha posterior a la que tiene';
  return '';
}

/**
 * Why «Crear tarea» is disabled, or '' (§Nueva tarea): a title, a day not before today, a business or «Tarea general», and for an admin at
 * least one person. Owner decision N14: with a business, `allowedAssignees` (its responsible and the admin herself) limits who it is for.
 */
export function newTaskBlocked({ title, date, today, general, accountId, admin, assignees, allowedAssignees = null }: { title: string; date: string | null; today: string; general: boolean; accountId: string | null; admin: boolean; assignees: readonly string[] | 'all_sellers'; allowedAssignees?: readonly string[] | null }): string {
  if (!title.trim()) return 'Escribí qué hay que hacer';
  if (!date || date < today) return 'Elegí hoy o una fecha posterior';
  if (!general && !accountId) return 'Elegí un negocio o marcá Tarea general';
  if (admin && assignees !== 'all_sellers' && assignees.length === 0) return 'Elegí para quién es';
  if (admin && !general && accountId && allowedAssignees) {
    if (assignees === 'all_sellers') return 'Una tarea de un negocio no puede ser para «Todos los vendedores»';
    if (assignees.some(email => !allowedAssignees.includes(email))) return 'Una tarea de un negocio es solo para su responsable';
  }
  return '';
}

/** Owner decision N14: hint under «¿Para quién?» once a business is chosen, naming its responsible (or saying it has none or is inactive). */
export function businessAssigneeHint({ responsibleName, hasResponsible, inactive = false }: { responsibleName: string | null; hasResponsible: boolean; inactive?: boolean }): string {
  const other = 'Para otra persona o para «Todos los vendedores», marcá «Tarea general».';
  if (hasResponsible && inactive) return `El responsable está inactivo: la tarea queda para vos. ${other}`;
  return hasResponsible ? `Una tarea de un negocio es para su responsable${responsibleName ? ` (${responsibleName})` : ''} o para vos. ${other}` : `Este negocio no tiene responsable: la tarea queda para vos. ${other}`;
}

/** One cell of the calendar grid. */
export type CalendarCell = { day: string; inMonth: boolean; today: boolean };
/** Every day from `from` to `to` (Monday–Sunday weeks), flagged when it belongs to `month` or is today. */
export function calendarCells({ from, to, month, today }: { from: string; to: string; month: string; today: string }): CalendarCell[] {
  const cells: CalendarCell[] = [];
  for (let day = from; day <= to && cells.length < 42; day = addDays({ day, n: 1 })) cells.push({ day, inMonth: day.startsWith(month), today: day === today });
  return cells;
}

/** The first and last day of the Monday–Sunday grid of a month, used until the server answers. */
export function monthRange({ month }: { month: string }): { from: string; to: string } {
  const first = `${month}-01`, last = addDays({ day: `${shiftMonth({ month, by: 1 })}-01`, n: -1 });
  return { from: addDays({ day: first, n: 1 - weekdayOf({ day: first }) }), to: addDays({ day: last, n: 7 - weekdayOf({ day: last }) }) };
}

/** First word of a title and a short business name for a calendar chip: «Propuesta · Los Aromos H1042». */
export function calendarChipText({ title, accountName, accountCode }: { title: string; accountName: string | null; accountCode: string | null }): string {
  const shortTitle = title.length > 18 ? `${title.slice(0, 17)}…` : title;
  if (!accountName) return shortTitle;
  const name = accountName.length > 16 ? `${accountName.slice(0, 15)}…` : accountName;
  return `${shortTitle} · ${name}${accountCode ? ` ${accountCode}` : ''}`;
}
