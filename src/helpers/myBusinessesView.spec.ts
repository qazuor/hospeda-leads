import { afterEach, describe, expect, it, vi } from 'vitest';
import { availableChannels, CHIP_OPTIONS, hasNarrowingFilters, listSubtitle, nextStepView, readBasicListState, readListMode, relativeDueText, SORT_OPTIONS, writeBasicListState, writeListMode, type BasicListState } from './myBusinessesView';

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

describe('myBusinessesView labels', () => {
  it('keeps chips and sorts as separate option lists with the spec labels', () => {
    expect(CHIP_OPTIONS.map(option => option.label)).toContain('No les interesa');
    expect(CHIP_OPTIONS).toHaveLength(10);
    expect(SORT_OPTIONS[0]).toEqual({ value: 'urgent', label: 'Lo urgente primero' });
  });
  it('words the subtitle by role', () => {
    expect(listSubtitle({ admin: false, total: 1234 })).toBe('Ves solo los negocios a tu nombre, también los que tienen un pedido de ayuda al admin · 1.234 en total');
    expect(listSubtitle({ admin: true, total: 1 })).toBe('1 negocio');
    expect(listSubtitle({ admin: true, total: 3 })).toBe('3 negocios');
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
