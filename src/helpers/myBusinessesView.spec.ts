import { afterEach, describe, expect, it, vi } from 'vitest';
import { availableChannels, CHIP_OPTIONS, chipCount, chipEmptyText, chipOptionsFor, defaultChipFor, hasNarrowingFilters, selectChip, serverChip, listSubtitle, nextStepView, readBasicListState, readListMode, relativeDueText, SORT_OPTIONS, writeBasicListState, writeListMode, type BasicListState } from './myBusinessesView';

const defaults: BasicListState = { chip: 'all', q: '', city: '', rubro: '', sort: 'urgent', responsible: 'all' };
const noChannels = { whatsapp: null, phone: null, instagram: null, email: null };

describe('myBusinessesView URL state', () => {
  it('falls back to the defaults for missing or unknown values', () => {
    // Arrange
    const params = new URLSearchParams('chip=bogus&sort=nope&rubro=Pesca');
    // Act
    const state = readBasicListState({ params });
    // Assert
    expect(state).toEqual(defaults);
  });
  it('round-trips every filter and keeps unrelated params', () => {
    const state: BasicListState = { chip: 'replied', q: 'río', city: 'Colón', rubro: 'Gastronomía', sort: 'name', responsible: 'none' };
    const written = writeBasicListState({ params: new URLSearchParams('tab=x'), state });
    expect(written.get('tab')).toBe('x');
    expect(readBasicListState({ params: written })).toEqual(state);
  });
  it('omits the defaults so a clean list has a clean URL', () => {
    expect(writeBasicListState({ params: new URLSearchParams('chip=today&q=a'), state: defaults }).toString()).toBe('');
  });
  it('treats only the chip, search, city and rubro as narrowing (the sort is not a filter)', () => {
    expect(hasNarrowingFilters({ state: { ...defaults, sort: 'name' } })).toBe(false);
    expect(hasNarrowingFilters({ state: { ...defaults, city: 'Colón' } })).toBe(true);
    expect(hasNarrowingFilters({ state: { ...defaults, chip: 'never' } })).toBe(true);
  });
});

describe('myBusinessesView seller «Mis negocios» chip', () => {
  const seller: BasicListState = { ...defaults, chip: 'mine', responsible: 'mine' };
  it('defaults to «Mis negocios» for sellers (clean URL, old URLs land there) and to «Todos» for admins', () => {
    // Arrange
    const options = { defaultResponsible: 'mine', defaultChip: defaultChipFor({ admin: false }) } as const;
    // Act + Assert
    expect(readBasicListState({ params: new URLSearchParams(''), ...options })).toEqual(seller);
    expect(writeBasicListState({ params: new URLSearchParams('chip=today'), state: seller, ...options }).toString()).toBe('');
    expect(writeBasicListState({ params: new URLSearchParams(''), state: { ...seller, chip: 'all', responsible: 'all' }, ...options }).toString()).toBe('chip=all&responsible=all');
    expect(readBasicListState({ params: new URLSearchParams('chip=all&responsible=all'), ...options })).toMatchObject({ chip: 'all', responsible: 'all' });
    expect(defaultChipFor({ admin: true })).toBe('all');
  });
  it('ignores chip=mine for admins', () => {
    expect(readBasicListState({ params: new URLSearchParams('chip=mine') }).chip).toBe('all');
  });
  it('puts «Mis negocios» first for sellers only', () => {
    expect(chipOptionsFor({ admin: false })[0]).toEqual({ value: 'mine', label: 'Mis negocios' });
    expect(chipOptionsFor({ admin: false })[1]!.label).toBe('Todos');
    expect(chipOptionsFor({ admin: true })).toBe(CHIP_OPTIONS);
  });
  it('maps «Mis negocios» to the server chip all', () => {
    expect(serverChip({ chip: 'mine' })).toBe('all');
    expect(serverChip({ chip: 'replied' })).toBe('replied');
  });
  it('syncs «Responsable» on a seller chip tap: Todos lists everyone, any other chip goes back to hers', () => {
    expect(selectChip({ state: seller, chip: 'all', admin: false })).toMatchObject({ chip: 'all', responsible: 'all' });
    expect(selectChip({ state: { ...seller, chip: 'all', responsible: 'all' }, chip: 'replied', admin: false })).toMatchObject({ chip: 'replied', responsible: 'mine' });
    expect(selectChip({ state: { ...seller, chip: 'all', responsible: 'all' }, chip: 'mine', admin: false })).toMatchObject({ chip: 'mine', responsible: 'mine' });
  });
  it('leaves «Responsable» alone for admins', () => {
    expect(selectChip({ state: { ...defaults, responsible: 'ana@example.test' }, chip: 'replied', admin: true })).toMatchObject({ chip: 'replied', responsible: 'ana@example.test' });
  });
  it('counts «Mis negocios» and «Todos» only under the matching scope', () => {
    const counts = { all: 9, replied: 2 } as unknown as Parameters<typeof chipCount>[0]['counts'];
    expect(chipCount({ counts, chip: 'mine', responsible: 'mine', admin: false })).toBe(9);
    expect(chipCount({ counts, chip: 'all', responsible: 'mine', admin: false })).toBeUndefined();
    expect(chipCount({ counts, chip: 'all', responsible: 'all', admin: false })).toBe(9);
    expect(chipCount({ counts, chip: 'replied', responsible: 'mine', admin: false })).toBe(2);
    expect(chipCount({ counts, chip: 'all', responsible: 'mine', admin: true })).toBe(9);
  });
  it('narrows against the default chip and words the empty states', () => {
    expect(hasNarrowingFilters({ state: seller, defaultChip: 'mine' })).toBe(false);
    expect(hasNarrowingFilters({ state: { ...seller, chip: 'all', responsible: 'all' }, defaultChip: 'mine' })).toBe(true);
    expect(chipEmptyText({ chip: 'mine', admin: false })).toBe('Todavía no tenés negocios a tu nombre.');
    expect(chipEmptyText({ chip: 'all', admin: false })).toBe('No hay negocios para mostrar.');
    expect(chipEmptyText({ chip: 'all', admin: true })).toBe('Todavía no tenés negocios a tu nombre.');
  });
});

describe('myBusinessesView labels', () => {
  it('keeps chips and sorts as separate option lists with the spec labels', () => {
    expect(CHIP_OPTIONS.map(option => option.label)).toContain('No les interesa');
    expect(CHIP_OPTIONS).toHaveLength(10);
    expect(SORT_OPTIONS[0]).toEqual({ value: 'urgent', label: 'Lo urgente primero' });
  });
  it('words the subtitle as a plain count', () => {
    expect(listSubtitle({ total: 1234 })).toBe('1.234 negocios');
    expect(listSubtitle({ total: 1 })).toBe('1 negocio');
    expect(listSubtitle({ total: 3 })).toBe('3 negocios');
  });
});

describe('nextStepView', () => {
  const today = '2026-12-02';
  it('marks overdue and today tasks', () => {
    expect(nextStepView({ row: { status: 'contacted', lastContact: null, nextTask: { id: '1', title: 'Llamar', dueDate: '2026-11-30', overdue: true } }, today })).toEqual({ tone: 'late', tag: 'Vencida', title: 'Llamar' });
    expect(nextStepView({ row: { status: 'contacted', lastContact: null, nextTask: { id: '1', title: 'Llamar', dueDate: today, overdue: false } }, today })).toMatchObject({ tone: 'today', tag: 'Hoy' });
  });
  it('words future days', () => {
    expect(relativeDueText({ dueDate: '2026-12-03', today })).toBe('Mañana');
    expect(relativeDueText({ dueDate: '2026-12-07', today })).toBe('En 5 días');
    expect(relativeDueText({ dueDate: '2027-03-12', today })).toBe('12 mar');
  });
  it('says «Primer contacto» for a new business never contacted and «Sin próximo paso» otherwise', () => {
    expect(nextStepView({ row: { status: 'new', lastContact: null, nextTask: null }, today })).toEqual({ tone: 'new', tag: 'Nuevo', title: 'Primer contacto' });
    expect(nextStepView({ row: { status: 'contacted', lastContact: null, nextTask: null }, today })).toEqual({ tone: 'none', tag: null, title: 'Sin próximo paso' });
  });
});

describe('availableChannels', () => {
  it('shows icons only for the channels the business has; a phone also allows WhatsApp', () => {
    expect(availableChannels({ channels: noChannels })).toEqual([]);
    expect(availableChannels({ channels: { ...noChannels, phone: '343' } })).toEqual(['whatsapp', 'call']);
    expect(availableChannels({ channels: { ...noChannels, instagram: '@a', email: 'a@b.c' } })).toEqual(['instagram', 'email']);
  });
});

describe('list mode storage', () => {
  afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });
  it('defaults to basic and remembers the mode per user', () => {
    expect(readListMode({ userId: 3 })).toBe('basic');
    writeListMode({ userId: 3, mode: 'advanced' });
    expect(readListMode({ userId: 3 })).toBe('advanced');
    expect(readListMode({ userId: 4 })).toBe('basic');
  });
  it('survives unavailable storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => writeListMode({ userId: 3, mode: 'advanced' })).not.toThrow();
    expect(readListMode({ userId: 3 })).toBe('basic');
  });
});
