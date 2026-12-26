import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MyBusinessRow } from '../../helpers/myBusinesses';

const api = vi.hoisted(() => ({ list: vi.fn(), settings: vi.fn(), note: vi.fn(), mobile: { value: false } }));
vi.mock('../../endpoints/my_businesses_GET.schema', () => ({ getMyBusinesses: api.list }));
vi.mock('../../endpoints/settings_GET.schema', () => ({ getSettings: api.settings }));
vi.mock('../../endpoints/business_notes_POST.schema', () => ({ saveBusinessNote: api.note }));
vi.mock('../../helpers/useIsMobile', () => ({ useIsMobile: () => api.mobile.value }));
vi.mock('../../helpers/useDebounce', () => ({ useDebounce: <T,>(value: T) => value }));
vi.mock('../../helpers/crmFeedback', () => ({ crmSuccess: vi.fn() }));
import { MyBusinessesBasic } from './MyBusinessesBasic';

const counts = { all: 2, replied: 1, today: 0, never: 1, contacted: 1, in_conversation: 0, interested: 0, retake: 0, clients: 0, not_interested: 0, unverified: 0 };
const base: MyBusinessRow = { id: '12', code: 'H12', name: 'Hostería Río', city: 'Colón', rubro: 'Alojamiento', status: 'contacted', verified: true, doNotContact: false, unreadCount: 1, lastContact: { kind: 'inbound', at: '2026-12-01T12:00:00Z', channel: 'whatsapp', how: null, outcome: null, text: { line: 'Te respondió · WhatsApp · ayer', detail: null } }, noAnswerStreak: 0, nextTask: { id: '5', title: 'Mandar propuesta', dueDate: '2026-11-20', overdue: true }, channels: { whatsapp: '343', phone: '343', instagram: null, email: null } } as MyBusinessRow;
const never: MyBusinessRow = { ...base, id: '13', code: 'H13', name: 'Cabañas Sol', status: 'new', unreadCount: 0, lastContact: null, nextTask: null, doNotContact: true, channels: { whatsapp: null, phone: null, instagram: '@sol', email: null } } as MyBusinessRow;

const Where = () => <output aria-label="url">{useLocation().search}</output>;
function setup({ admin = false, entry = '/accounts' }: { admin?: boolean; entry?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<MantineProvider><QueryClientProvider client={client}><MemoryRouter initialEntries={[entry]}><MyBusinessesBasic admin={admin} modeSwitch={<span>switch</span>}/><Where/></MemoryRouter></QueryClientProvider></MantineProvider>);
}

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  api.mobile.value = false;
  api.list.mockResolvedValue({ rows: [base, never], total: 2, counts, cities: ['Colón', 'Paraná'] });
  api.settings.mockResolvedValue({ users: [{ id: 2, email: 'ana@example.test', displayName: 'Ana', role: 'user' }, { id: 3, email: 'baja@example.test', displayName: 'Vendedora de baja', role: 'user', deactivatedAt: '2026-12-01T00:00:00.000Z' }] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('MyBusinessesBasic (desktop)', () => {
  it('shows the plain count, the seller «Responsable» selector, the five columns and the H code', async () => {
    // Arrange + Act
    setup();
    // Assert
    expect(await screen.findByText('Hostería Río')).toBeTruthy();
    expect(screen.getByText('2 negocios')).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map(header => header.textContent)).toEqual(['Negocio', 'Estado', 'Último contacto', 'Próximo paso', 'Contactar']);
    expect(screen.getByText('H12')).toBeTruthy();
    expect(screen.getByText('Te respondió · WhatsApp · ayer')).toBeTruthy();
    expect(screen.getByText('Mandar propuesta')).toBeTruthy();
    expect(screen.getByText('Primer contacto')).toBeTruthy();
    expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('mine');
    expect([...(screen.getByLabelText('Responsable') as HTMLSelectElement).options].map(option => option.textContent)).toEqual(['Mis negocios', 'Todos', 'Sin responsable']);
    expect(screen.getByText('Mostrando 2 de 2')).toBeTruthy();
  });
  it('lets a seller list everyone\'s businesses and the unassigned ones, sending «Responsable» to the server', async () => {
    setup();
    await screen.findByText('Hostería Río');
    expect(api.list.mock.calls[0]![0].responsible).toBeUndefined();
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'all' } });
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ responsible: 'all' }), expect.anything()));
    expect(screen.getByLabelText('url').textContent).toBe('?responsible=all');
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'none' } });
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ responsible: 'none' }), expect.anything()));
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'mine' } });
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe(''));
  });
  it('starts a seller on «Mis negocios» first in the row and «Todos» switches «Responsable» to everyone', async () => {
    setup();
    await screen.findByText('Hostería Río');
    const row = screen.getByRole('group', { name: 'Filtrar por' });
    expect(within(row).getAllByRole('button')[0]!.textContent).toMatch(/^Mis negocios/);
    expect(within(row).getByRole('button', { name: /Mis negocios/ }).getAttribute('aria-pressed')).toBe('true');
    expect(api.list.mock.calls[0]![0]).toMatchObject({ chip: 'all' });
    fireEvent.click(within(row).getByRole('button', { name: /^Todos/ }));
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ chip: 'all', responsible: 'all' }), expect.anything()));
    expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('all');
    expect(screen.getByLabelText('url').textContent).toBe('?chip=all&responsible=all');
    fireEvent.click(within(row).getByRole('button', { name: /Te respondieron/ }));
    await waitFor(() => expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('mine'));
    expect(screen.getByLabelText('url').textContent).toBe('?chip=replied');
    expect(api.list.mock.calls.at(-1)?.[0].responsible).toBeUndefined();
  });
  it('respects a manual «Responsable» change until the next chip tap', async () => {
    setup({ entry: '/accounts?chip=replied' });
    await screen.findByText('Hostería Río');
    fireEvent.change(screen.getByLabelText('Responsable'), { target: { value: 'none' } });
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe('?chip=replied&responsible=none'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Filtrar por' })).getByRole('button', { name: /Nunca contactados/ }));
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe('?chip=never'));
  });
  it('shows Limpiar on «Todos» and returns the seller to «Mis negocios»', async () => {
    setup({ entry: '/accounts?chip=all&responsible=all' });
    await screen.findByText('Hostería Río');
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe(''));
  });
  it('keeps admins without the «Mis negocios» chip and on «Todos»', async () => {
    setup({ admin: true });
    await screen.findByText('Hostería Río');
    const row = screen.getByRole('group', { name: 'Filtrar por' });
    expect(within(row).queryByRole('button', { name: /Mis negocios/ })).toBeNull();
    expect(within(row).getAllByRole('button')[0]!.textContent).toMatch(/^Todos/);
    fireEvent.click(within(row).getByRole('button', { name: /Te respondieron/ }));
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe('?chip=replied'));
    expect((screen.getByLabelText('Responsable') as HTMLSelectElement).value).toBe('all');
  });
  it('keeps «Ordenar por» apart from the chips and writes both to the URL', async () => {
    setup();
    await screen.findByText('Hostería Río');
    fireEvent.click(within(screen.getByRole('group', { name: 'Filtrar por' })).getByRole('button', { name: /Te respondieron/ }));
    fireEvent.change(screen.getByLabelText('Ordenar por'), { target: { value: 'name' } });
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe('?chip=replied&sort=name'));
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ chip: 'replied', sort: 'name', page: 1 }), expect.anything()));
    expect(api.list.mock.calls.at(-1)?.[0].responsible).toBeUndefined();
  });
  it('shows contact icons only for available channels and blocks them for «No contactar»', async () => {
    setup();
    await screen.findByText('Hostería Río');
    const open = screen.getByRole('group', { name: 'Contactar a Hostería Río' });
    expect(within(open).getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe('/accounts/12?contact=whatsapp');
    expect(within(open).queryByRole('link', { name: 'Instagram' })).toBeNull();
    const blocked = screen.getByRole('group', { name: 'Contactar a Cabañas Sol' });
    expect(within(blocked).queryByRole('link')).toBeNull();
    expect(within(blocked).getByRole('button', { name: 'Instagram' }).hasAttribute('disabled') || within(blocked).getByRole('button', { name: 'Instagram' }).getAttribute('aria-disabled') === 'true').toBe(true);
    // Owner decision N15: a note is not a contact, so «Nota» stays open on a No contactar business.
    const note = within(blocked).getByRole('button', { name: 'Nota' });
    expect(note.hasAttribute('disabled') || note.getAttribute('aria-disabled') === 'true').toBe(false);
  });
  it('disables every contact action of a business the seller cannot modify (read only)', async () => {
    api.list.mockResolvedValue({ rows: [{ ...base, canModify: false }], total: 1, counts, cities: [] });
    setup();
    await screen.findByText('Hostería Río');
    const group = screen.getByRole('group', { name: 'Contactar a Hostería Río' });
    expect(within(group).queryByRole('link')).toBeNull();
    for (const button of within(group).getAllByRole('button')) expect(button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true').toBe(true);
  });
  it('gives admins the «Responsable» filter and sends it', async () => {
    setup({ admin: true });
    await screen.findByText('Hostería Río');
    expect(screen.getByText('2 negocios')).toBeTruthy();
    const select = await screen.findByLabelText('Responsable');
    await waitFor(() => expect(within(select).getByText('Ana')).toBeTruthy());
    expect(within(select).queryByText('Vendedora de baja')).toBeNull();
    fireEvent.change(select, { target: { value: 'none' } });
    await waitFor(() => expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ responsible: 'none' }), expect.anything()));
  });
  it('words the empty state of the chip', async () => {
    api.list.mockResolvedValue({ rows: [], total: 0, counts, cities: [] });
    setup({ entry: '/accounts?chip=today' });
    expect(await screen.findByText('No tenés negocios para contactar hoy.')).toBeTruthy();
  });
  it('saves a note once with a request key and keeps the text on error', async () => {
    api.note.mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValueOnce({ ok: true });
    setup();
    await screen.findByText('Hostería Río');
    fireEvent.click(within(screen.getByRole('group', { name: 'Contactar a Hostería Río' })).getByRole('button', { name: /Nota/ }));
    fireEvent.change(await screen.findByPlaceholderText('Escribí lo que querés recordar de este negocio'), { target: { value: 'Prefiere que lo llamen a la tarde' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar nota' }));
    expect(await screen.findByText('Sin conexión')).toBeTruthy();
    expect((screen.getByPlaceholderText('Escribí lo que querés recordar de este negocio') as HTMLTextAreaElement).value).toBe('Prefiere que lo llamen a la tarde');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(api.note).toHaveBeenCalledTimes(2));
    expect(api.note.mock.calls[0]?.[0]).toMatchObject({ accountId: '12', body: 'Prefiere que lo llamen a la tarde' });
    expect(api.note.mock.calls[1]?.[0].requestKey).toBe(api.note.mock.calls[0]?.[0].requestKey);
  });
});

describe('MyBusinessesBasic (phone)', () => {
  it('puts «Mis negocios» and «Todos» first in the seller row', async () => {
    api.mobile.value = true;
    setup();
    await screen.findByText('Hostería Río');
    const names = screen.getAllByRole('button').map(button => button.textContent ?? '');
    const mine = names.findIndex(name => /^Mis negocios/.test(name)), all = names.findIndex(name => /^Todos/.test(name));
    expect(mine).toBeGreaterThan(-1);
    expect(all).toBe(mine + 1);
  });
  it('lists cards and applies filters and sort from the sheet only on «Ver N negocios»', async () => {
    api.mobile.value = true;
    setup();
    expect(await screen.findByText('Hostería Río')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lo urgente primero/ }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByLabelText(/Nunca contactados/));
    fireEvent.click(within(sheet).getByLabelText('Nombre A‑Z'));
    expect(screen.getByLabelText('url').textContent).toBe('');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Ver 1 negocio' }));
    await waitFor(() => expect(screen.getByLabelText('url').textContent).toBe('?chip=never&sort=name'));
  });
});
