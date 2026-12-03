import { CRM_TIME_ZONE, localDay } from './workDates';

/**
 * Spec 111 Inicio (tablero 1, M1): presentation rules of the greeting, the task tags and the «Últimos mensajes» rows. Pure functions;
 * days are Argentine calendar days.
 */

/** Long Argentine date of the greeting, capitalised: «Miércoles 2 de diciembre». */
export function greetingDate({ now = new Date() }: { now?: Date } = {}): string {
  const text = now.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: CRM_TIME_ZONE }).replace(',', '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Whole days from Argentine `today` to the calendar day `day` (YYYY-MM-DD); negative in the past. */
export function daysFromToday({ day, now = new Date() }: { day: string; now?: Date }): number {
  const today = localDay(now);
  return Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}

/** Title of the Inicio agenda: it lists overdue, today's and tomorrow's tasks (spec 111 line 101), so it is not just «Para hoy» (smoke 2). */
export const HOME_AGENDA_TITLE='Para hoy y mañana';

/** Tag of a task of «Para hoy y mañana»: tone and text («Vencida · ayer», «Vencida · hace 3 días», «Hoy», «Mañana»). */
export function homeTaskTag({ bucket, dueDate, now = new Date() }: { bucket: 'overdue' | 'today' | 'tomorrow'; dueDate: string; now?: Date }): { tone: 'late' | 'today' | 'plain'; text: string } {
  if (bucket === 'today') return { tone: 'today', text: 'Hoy' };
  if (bucket === 'tomorrow') return { tone: 'plain', text: 'Mañana' };
  const days = -daysFromToday({ day: dueDate, now });
  return { tone: 'late', text: days <= 1 ? 'Vencida · ayer' : `Vencida · hace ${days} días` };
}

const WEEKDAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const;

/** «hace 20 min», «hace 1 h», «ayer», a weekday within the week («lun») or «12/11» for older messages. */
export function shortAgo({ at, now = new Date() }: { at: Date | string; now?: Date }): string {
  const instant = typeof at === 'string' ? new Date(at) : at;
  const minutes = Math.max(0, Math.floor((now.getTime() - instant.getTime()) / 60_000));
  const days = -daysFromToday({ day: localDay(instant), now });
  if (days <= 0) return minutes < 1 ? 'recién' : minutes < 60 ? `hace ${minutes} min` : `hace ${Math.floor(minutes / 60)} h`;
  if (days === 1) return 'ayer';
  if (days < 7) return WEEKDAY_SHORT[new Date(`${localDay(instant)}T12:00:00Z`).getUTCDay()];
  const [, month, day] = localDay(instant).split('-');
  return `${day}/${month}`;
}

/** «1 nuevo» / «N nuevos», or null without unread messages. */
export const unreadText = ({ count }: { count: number }): string | null => count <= 0 ? null : count === 1 ? '1 nuevo' : `${count} nuevos`;

/** Last text of a conversation row: «Vos: …» when it was outgoing, quoted otherwise; «Sin texto» when empty. */
export function messagePreview({ text, outgoing }: { text: string; outgoing: boolean }): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Sin texto';
  return outgoing ? `Vos: ${clean}` : `“${clean}”`;
}
