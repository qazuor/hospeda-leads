import type { MyBusinessChip, MyBusinessRow, MyBusinessSort } from './myBusinesses';

/**
 * Spec 111 «Mis negocios», basic mode (D10, tablero 2, M2, M3): labels, URL state and per-row presentation. Pure and client-side; the
 * server owns the rules (myBusinesses.ts). Kept free of server imports so the page bundle stays small.
 */

/** Chips in screen order with their label. */
export const CHIP_OPTIONS: readonly { value: MyBusinessChip; label: string }[] = [
  { value: 'all', label: 'Todos' }, { value: 'replied', label: 'Te respondieron' }, { value: 'today', label: 'Para contactar hoy' },
  { value: 'never', label: 'Nunca contactados' }, { value: 'contacted', label: 'Contactados' }, { value: 'in_conversation', label: 'En conversación' }, { value: 'interested', label: 'Interesados' },
  { value: 'retake', label: 'Para retomar' }, { value: 'clients', label: 'Clientes' }, { value: 'not_interested', label: 'No les interesa' },
  { value: 'unverified', label: 'Sin verificar' },
];
/** Client-side chip of a seller: her own businesses. The server has no such chip: it is `all` with «Responsable» `mine` (see {@link serverChip}). */
export type BasicChip = MyBusinessChip | 'mine';
/** «Mis negocios» chip option (sellers only, first in the row). */
export const MINE_CHIP_OPTION: { value: BasicChip; label: string } = { value: 'mine', label: 'Mis negocios' };
/** Chip options of the row/sheet: sellers get «Mis negocios» first, admins keep the plain list. */
export const chipOptionsFor = ({ admin }: { admin: boolean }): readonly { value: BasicChip; label: string }[] => admin ? CHIP_OPTIONS : [MINE_CHIP_OPTION, ...CHIP_OPTIONS];
/** Chip selected by default when entering the list (admin «Todos», seller «Mis negocios»). */
export const defaultChipFor = ({ admin }: { admin: boolean }): BasicChip => admin ? 'all' : 'mine';
/** The chip the server understands: «Mis negocios» is `all` scoped by «Responsable». */
export const serverChip = ({ chip }: { chip: BasicChip }): MyBusinessChip => chip === 'mine' ? 'all' : chip;
/** Chips shown in the horizontal row on phones (M2); the rest live in the filters sheet. */
export const MOBILE_ROW_CHIPS: readonly BasicChip[] = ['all', 'replied', 'never'];
/** Phone row of a seller: «Mis negocios» first, then «Todos». */
export const SELLER_MOBILE_ROW_CHIPS: readonly BasicChip[] = ['mine', 'all', 'replied', 'never'];
/** «Ordenar por» options in screen order. */
export const SORT_OPTIONS: readonly { value: MyBusinessSort; label: string }[] = [
  { value: 'urgent', label: 'Lo urgente primero' }, { value: 'last_contact_asc', label: 'Último contacto más viejo' },
  { value: 'last_contact_desc', label: 'Último contacto más reciente' }, { value: 'next_task', label: 'Próxima tarea' },
  { value: 'name', label: 'Nombre A‑Z' }, { value: 'recent', label: 'Agregados hace poco' },
];
/** Rubros of the basic mode. */
export const RUBRO_OPTIONS = ['Alojamiento', 'Gastronomía', 'Experiencias'] as const;
/** A rubro of the basic mode. */
export type Rubro = typeof RUBRO_OPTIONS[number];

/** Filters of the basic mode as they live in the URL (`chip=`, `q=`, `city=`, `rubro=`, `sort=`, `responsible=`). */
export type BasicListState = { chip: BasicChip; q: string; city: string; rubro: Rubro | ''; sort: MyBusinessSort; responsible: string };

const isChip = (value: string | null, allowMine: boolean): value is BasicChip => CHIP_OPTIONS.some(option => option.value === value) || (allowMine && value === 'mine');
const isSort = (value: string | null): value is MyBusinessSort => SORT_OPTIONS.some(option => option.value === value);
const isRubro = (value: string | null): value is Rubro => (RUBRO_OPTIONS as readonly string[]).includes(value ?? '');

/** «Responsable» value of a seller's own businesses (her default; the server answers it without a responsible param). */
export const MINE_RESPONSIBLE = 'mine';
/** «Responsable» options of the basic list for a seller: hers (default), all of them or the unassigned ones (owner decision 2026-12-19). */
export const SELLER_RESPONSIBLE_OPTIONS: readonly { value: string; label: string }[] = [{ value: MINE_RESPONSIBLE, label: 'Mis negocios' }, { value: 'all', label: 'Todos' }, { value: 'none', label: 'Sin responsable' }];

/** Reads the basic-mode state from the URL; unknown values fall back to the defaults (Todos, Lo urgente primero, «Responsable» `defaultResponsible`: admin «all», seller `mine`). */
export function readBasicListState({ params, defaultResponsible = 'all', defaultChip = 'all' }: { params: URLSearchParams; defaultResponsible?: string; defaultChip?: BasicChip }): BasicListState {
  const chip = params.get('chip'), sort = params.get('sort'), rubro = params.get('rubro');
  return { chip: isChip(chip, defaultChip === 'mine') ? chip : defaultChip, q: params.get('q') ?? '', city: params.get('city') ?? '', rubro: isRubro(rubro) ? rubro : '', sort: isSort(sort) ? sort : 'urgent', responsible: params.get('responsible') ?? defaultResponsible };
}

/** Writes the state back keeping unrelated params; defaults are omitted so a clean list has a clean URL. */
export function writeBasicListState({ params, state, defaultResponsible = 'all', defaultChip = 'all' }: { params: URLSearchParams; state: BasicListState; defaultResponsible?: string; defaultChip?: BasicChip }): URLSearchParams {
  const next = new URLSearchParams(params);
  const values: Record<keyof BasicListState, string> = { chip: state.chip === defaultChip ? '' : state.chip, q: state.q.trim() ? state.q : '', city: state.city, rubro: state.rubro, sort: state.sort === 'urgent' ? '' : state.sort, responsible: state.responsible === defaultResponsible ? '' : state.responsible };
  for (const [key, value] of Object.entries(values)) { if (value) next.set(key, value); else next.delete(key); }
  return next;
}

/** True when any filter other than the sort is applied: search, city, rubro or a chip other than the default (Limpiar shows then). */
export const hasNarrowingFilters = ({ state, defaultChip = 'all' }: { state: BasicListState; defaultChip?: BasicChip }): boolean => !!(state.q.trim() || state.city || state.rubro || state.chip !== defaultChip);

/**
 * Seller chip taps keep «Responsable» coherent (owner decision 2026-12-19, option 2): «Todos» lists everyone's businesses, any other chip
 * goes back to her own. Admins only change the chip. A manual «Responsable» change afterwards is kept until the next chip tap.
 */
export function selectChip({ state, chip, admin }: { state: BasicListState; chip: BasicChip; admin: boolean }): BasicListState {
  if (admin) return { ...state, chip };
  return { ...state, chip, responsible: chip === 'all' ? 'all' : MINE_RESPONSIBLE };
}

/** Count shown on a chip. The counts belong to the current «Responsable» scope, so a seller's «Mis negocios» / «Todos» chips show one only when the scope matches. */
export function chipCount({ counts, chip, responsible, admin }: { counts: Readonly<Record<MyBusinessChip, number>> | undefined; chip: BasicChip; responsible: string; admin: boolean }): number | undefined {
  if (!counts) return undefined;
  if (admin || (chip !== 'mine' && chip !== 'all')) return counts[serverChip({ chip })];
  return responsible === (chip === 'mine' ? MINE_RESPONSIBLE : 'all') ? counts.all : undefined;
}

/** Empty-state text of each chip (spec §Casos borde: «No tenés negocios para contactar hoy»). */
export const CHIP_EMPTY_TEXT: Readonly<Record<BasicChip, string>> = {
  mine: 'Todavía no tenés negocios a tu nombre.', all: 'No hay negocios para mostrar.', replied: 'Nadie te respondió todavía. Cuando un negocio te escriba, aparece acá.',
  today: 'No tenés negocios para contactar hoy.', never: 'Ya contactaste a todos tus negocios.', contacted: 'No tenés negocios esperando que te contesten.', in_conversation: 'No tenés negocios en conversación.',
  interested: 'No tenés negocios interesados por ahora.', retake: 'No tenés negocios para retomar hoy.', clients: 'Todavía no tenés clientes.',
  not_interested: 'Ningún negocio te dijo que no.', unverified: 'Todos tus negocios están verificados.',
};

/** Empty text of a chip; the admin «Todos» keeps its original wording. */
export const chipEmptyText = ({ chip, admin }: { chip: BasicChip; admin: boolean }): string => admin && chip === 'all' ? CHIP_EMPTY_TEXT.mine : CHIP_EMPTY_TEXT[chip];

/** «Próximo paso» of a row: tag tone/text plus the task title; Nuevo without contact says «Primer contacto». */
export function nextStepView({ row, today }: { row: Pick<MyBusinessRow, 'nextTask' | 'status' | 'lastContact'>; today: string }): { tone: 'late' | 'today' | 'plain' | 'new' | 'none'; tag: string | null; title: string } {
  const task = row.nextTask;
  if (task) {
    if (task.overdue) return { tone: 'late', tag: 'Vencida', title: task.title };
    if (task.dueDate === today) return { tone: 'today', tag: 'Hoy', title: task.title };
    return { tone: 'plain', tag: relativeDueText({ dueDate: task.dueDate, today }), title: task.title };
  }
  if (row.status === 'new' && !row.lastContact) return { tone: 'new', tag: 'Nuevo', title: 'Primer contacto' };
  return { tone: 'none', tag: null, title: 'Sin próximo paso' };
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;
/** Future due day in words: «Mañana», «En 5 días» within two weeks, otherwise «12 mar». */
export function relativeDueText({ dueDate, today }: { dueDate: string; today: string }): string {
  const days = Math.round((Date.parse(`${dueDate}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  if (days === 1) return 'Mañana';
  if (days > 1 && days <= 14) return `En ${days} días`;
  const [, month, day] = dueDate.split('-');
  return `${Number(day)} ${MONTHS[Number(month) - 1]}`;
}

/** Contact channel of a row, in the mockup order. */
export type RowChannel = 'whatsapp' | 'call' | 'instagram' | 'email';
/** Channels the business has (icons only for those, spec §Mis negocios columnas). WhatsApp also works from the phone. */
export function availableChannels({ channels }: { channels: MyBusinessRow['channels'] }): RowChannel[] {
  return [...(channels.whatsapp || channels.phone ? ['whatsapp' as const] : []), ...(channels.phone || channels.whatsapp ? ['call' as const] : []), ...(channels.instagram ? ['instagram' as const] : []), ...(channels.email ? ['email' as const] : [])];
}
/** Label of each channel icon. */
export const CHANNEL_LABELS: Readonly<Record<RowChannel, string>> = { whatsapp: 'WhatsApp', call: 'Llamar', instagram: 'Instagram', email: 'Email' };

/** Subtitle of the page: the plain count of the list (sellers and admins alike since the owner decision of 2026-12-19). */
export function listSubtitle({ total }: { total: number }): string {
  return `${total.toLocaleString('es-AR')} ${total === 1 ? 'negocio' : 'negocios'}`;
}

const MODE_KEY = 'hospeda-business-list-mode';
/** The list mode the user picked last («Básico» by default); storage may be unavailable. */
export function readListMode({ userId }: { userId: number }): 'basic' | 'advanced' {
  try { return localStorage.getItem(`${MODE_KEY}:${userId}`) === 'advanced' ? 'advanced' : 'basic'; } catch { return 'basic'; }
}
/** Remembers the list mode per user; a storage failure keeps the in-memory choice. */
export function writeListMode({ userId, mode }: { userId: number; mode: 'basic' | 'advanced' }): void {
  try { localStorage.setItem(`${MODE_KEY}:${userId}`, mode); } catch { /* Storage may be unavailable. */ }
}
