import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { DNC_ACTION_REASON } from '../../helpers/businessRecord';

const api = vi.hoisted(() => ({ detail: vi.fn(), work: vi.fn(), role: 'user', phone: false }));
vi.mock('../../endpoints/commercial.schema', async original => ({ ...await original<typeof import('../../endpoints/commercial.schema')>(), getCommercialDetail: api.detail }));
vi.mock('../../endpoints/work.schema', async original => ({ ...await original<typeof import('../../endpoints/work.schema')>(), getWork: api.work }));
vi.mock('../../helpers/useAuth', () => ({ useAuth: () => ({ authState: { type: 'authenticated', user: { id: 3, email: 'seller@example.com', role: api.role, displayName: 'Ana' } } }) }));
vi.mock('./BusinessTimeline', () => ({ BusinessTimeline: () => <div>Historia cargada</div>, dncSince: () => null }));
vi.mock('../BusinessContactDialog', () => ({ BusinessContactDialog: ({ initialChannel }: { initialChannel?: string }) => { const [typed, setTyped] = React.useState(''); return <div role="dialog">Mensaje por {initialChannel}<input aria-label="Destinatario elegido" value={typed} onChange={event => setTyped(event.target.value)}/></div>; } }));
vi.mock('./RegisterCommunicationDialog', async original => ({ ...await original<typeof import('./RegisterCommunicationDialog')>(), RegisterCommunicationDialog: ({ openedFrom }: { openedFrom: string }) => <div role="dialog">Registrar desde {openedFrom}</div> }));
vi.mock('../CommercialEditor', () => ({ CommercialEditor: ({ target }: { target: { kind: string; focus?: string } }) => <div role="dialog">editor {target.kind} {target.focus ?? 'sin foco'}</div> }));
import { BusinessRecord } from './BusinessRecord';

const account = { id: '42', code: 'H42', nombre: 'Hotel Sol', ciudad: 'Colón', status: 'contacted', verified: false, doNotContact: false, archivedAt: null, deletedAt: null, referredToLeandro: false,
  telefono: '3447 421180', whatsapp: null, email: null, perfilInstagram: 'hotelsol', classifications: [{ tipo: 'Alojamiento', subtipo: 'Hotel' }], responsibleName: 'Ana', noAnswerStreak: 0 };
const detail = (over: Record<string, unknown> = {}) => ({ account: { ...account, ...over }, contacts: [{ id: 'c1', name: 'Carlos', position: 'Dueño', isPrimary: true, phone: null, email: null }],
  sellerGroup: null, users: [], nextTasks: [{ id: 't1', title: 'Volver a llamar', dueDate: '2020-01-01' }, { id: 't2', title: 'Mandar precios', dueDate: '2099-01-01' }], pendingSale: null, pendingReport: null, canEditContactData: true, canModify: true, canAddNote: true });
const Where = () => <output aria-label="url">{useLocation().search}</output>;
const show = (entry = '/accounts/42') => render(<MantineProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={[entry]}><BusinessRecord accountId="42"/><Where/></MemoryRouter></QueryClientProvider></MantineProvider>);

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: api.phone && query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  api.role = 'user'; api.phone = false;
  api.detail.mockResolvedValue(detail());
  api.work.mockResolvedValue({ tasks: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('BusinessRecord (desktop)', () => {
  it('shows name, code, person flags, channels it has and the next task with +N', async () => {
    // Arrange + Act
    show();
    // Assert
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect(screen.getAllByText('H42').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin verificar').length).toBeGreaterThan(0);
    expect((screen.getByRole('button', { name: 'WhatsApp' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Email' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Agregar email' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getAllByText(/Volver a llamar/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '+1 tarea más' })).toBeTruthy();
    expect(screen.getByText('Historia cargada')).toBeTruthy();
  });

  it('opens the channel requested by ?contact= and clears the param', async () => {
    show('/accounts/42?contact=instagram&tab=x');
    expect(await screen.findByText('Mensaje por instagram')).toBeTruthy();
    expect(screen.getByLabelText('url').textContent).toBe('?tab=x');
  });

  it('opens «Registrar comunicación» from ?register= (user script)', async () => {
    show('/accounts/42?register=whatsapp');
    expect(await screen.findByText('Registrar desde whatsapp')).toBeTruthy();
  });

  it('opens «Registrar comunicación» as the primary action', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Registrar comunicación' }));
    expect(screen.getByText('Registrar desde general')).toBeTruthy();
  });

  it('blocks every contact action of a No contactar business and ignores ?contact=', async () => {
    api.detail.mockResolvedValue(detail({ doNotContact: true }));
    show('/accounts/42?contact=whatsapp');
    expect(await screen.findByText(/Pidió que no lo contactemos más/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'WhatsApp' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Registrar comunicación' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Mensaje por/)).toBeNull();
    expect(DNC_ACTION_REASON).toContain('admin');
  });

  it('opens a business of another seller read only: banner with «Reclamar este negocio», no contact or register actions', async () => {
    api.detail.mockResolvedValue({ ...detail({ responsibleName: null, hasResponsible: true }), canModify: false, canEditContactData: false, canAddNote: false,
      access: { readOnly: true, unassigned: false, requestKind: 'transfer', responsibleIsAdmin: false, handedOverByMe: false, requestPending: false } });
    show('/accounts/42?contact=whatsapp');
    expect(await screen.findByRole('button', { name: 'Reclamar este negocio' })).toBeTruthy();
    expect(screen.getAllByText('A cargo de otro vendedor').length).toBeGreaterThan(0);
    expect(screen.getByText('Historia cargada')).toBeTruthy();
    for (const name of ['WhatsApp', 'Registrar comunicación', 'Cargar tarea']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByText(/Mensaje por/)).toBeNull();
    // Nothing to offer in «…» (no verify, report, refer or admin entries) on someone else's business.
    expect(screen.queryByRole('button', { name: 'Más acciones' })).toBeNull();
  });

  it('shows no read-only banner on the seller\'s own business', async () => {
    show();
    await screen.findByRole('heading', { name: /Hotel Sol/ });
    expect(screen.queryByRole('button', { name: 'Reclamar este negocio' })).toBeNull();
  });

  it('keeps «Agregar nota» open on a No contactar business: a note is not a contact (owner decision N15)', async () => {
    api.detail.mockResolvedValue({ ...detail({ doNotContact: true }), canModify: false, canEditContactData: false, canAddNote: true });
    show();
    expect(await screen.findByText(/Pidió que no lo contactemos más/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Registrar comunicación' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'WhatsApp' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Agregar nota' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('locks «Agregar nota» when the server says notes are off (someone else\'s)', async () => {
    api.detail.mockResolvedValue({ ...detail(), canModify: false, canEditContactData: false, canAddNote: false });
    show();
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Agregar nota' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains a seller\'s archived business and hides the actions that cannot work (smoke 3 m5)', async () => {
    api.detail.mockResolvedValue({ ...detail({ archivedAt: '2026-11-01T00:00:00Z' }), canModify: false, canEditContactData: false, canAddNote: false });
    show();
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect(screen.getByText('Este negocio está archivado. Pedile al admin que lo reactive.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Agregar nota' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'WhatsApp' })).toBeNull();
    // Review of bc0f83ee: no guard. The read-only archived record has no «Más acciones» menu at all, so «Derivar al admin» cannot appear.
    expect(screen.queryByRole('button', { name: 'Más acciones' })).toBeNull();
    expect(screen.queryByText('Derivar al admin')).toBeNull();
  });

  it('never offers the admin referral actions to a seller who asked for help', async () => {
    api.detail.mockResolvedValue(detail({ referredToLeandro: true, referralMode: 'help' }));
    show();
    expect(await screen.findByText('Ayuda del admin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    expect(screen.queryByText('Cerrar ayuda')).toBeNull();
    expect(screen.queryByText('Derivar al admin')).toBeNull();
  });

  it('derives in the mode the seller picks, with the optional reason', async () => {
    const save = vi.spyOn(await import('../../endpoints/commercial.schema'), 'saveCommercial').mockResolvedValue({ id: '42' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Más acciones' }));
    fireEvent.click(await screen.findByText('Derivar al admin'));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Derivar' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    expect(within(dialog).getByText(/Si se vende, la venta es tuya/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('radio', { name: /Pedir ayuda al admin/ }));
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Pide precio especial' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pedir ayuda al admin' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ action: 'refer', accountId: '42', referred: true, mode: 'help', note: 'Pide precio especial' }));
    save.mockRestore();
  });
});

describe('«Agregar …» instead of a disabled channel (owner request 2026-12-03)', () => {
  it('opens the business editor focused on the missing field', async () => {
    // Arrange
    api.detail.mockResolvedValue(detail({ telefono: null, perfilInstagram: null }));
    show();
    // Act
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar WhatsApp' }));
    // Assert
    expect(screen.getByRole('dialog').textContent).toBe('editor account whatsapp');
    expect(screen.getByRole('button', { name: 'Agregar teléfono fijo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Agregar Instagram' })).toBeTruthy();
  });

  it('keeps the disabled button on someone else\'s business', async () => {
    api.detail.mockResolvedValue({ ...detail(), canModify: false, canEditContactData: false, canAddNote: false });
    show();
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Email' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /^Agregar (email|WhatsApp|teléfono fijo|Instagram)$/ })).toBeNull();
  });

  it('never turns a No contactar business into «Agregar …», not even for an admin', async () => {
    api.role = 'admin';
    api.detail.mockResolvedValue(detail({ doNotContact: true }));
    show();
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Email' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /^Agregar (email|WhatsApp|teléfono fijo|Instagram)$/ })).toBeNull();
  });

  it('offers it on the phone layout too: the visible labelled button opens the editor, the hidden compact one carries the «+» badge', async () => {
    api.phone = true;
    show();
    expect(await screen.findByRole('tab', { name: 'Historia' })).toBeTruthy();
    // While not collapsed the compact header is aria-hidden and inert, so only the full header's button is exposed.
    const visible = screen.getByRole('button', { name: 'Agregar email' });
    expect(visible.closest('[inert]')).toBeNull();
    fireEvent.click(visible);
    expect(screen.getByText('editor account email')).toBeTruthy();
    const compact = screen.getAllByRole('button', { name: 'Agregar email', hidden: true }).find(button => button !== visible)!;
    expect(compact.closest('[inert]')).toBeTruthy();
    expect(compact.querySelector('svg + span[aria-hidden="true"]')).toBeTruthy();
  });

  it('tells an admin to unarchive an archived business instead of offering «Agregar …»', async () => {
    api.role = 'admin';
    api.detail.mockResolvedValue(detail({ archivedAt: '2026-11-01T00:00:00Z' }));
    show();
    expect(await screen.findByRole('heading', { name: /Hotel Sol/ })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Email' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Agregar email' })).toBeNull();
  });
});

describe('Referral admin actions (owner decision 2026-12-02)', () => {
  it('an admin closes the help and switches the mode from «Más acciones»', async () => {
    api.role = 'admin';
    api.detail.mockResolvedValue(detail({ referredToLeandro: true, referralMode: 'handover' }));
    const save = vi.spyOn(await import('../../endpoints/commercial.schema'), 'saveCommercial').mockResolvedValue({ id: '42' });
    show();
    expect(await screen.findByText('Pasado al admin')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    fireEvent.click(await screen.findByText('Cambiar a ayuda'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cambiar a ayuda' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ action: 'referral_mode', accountId: '42', mode: 'help' }));
    save.mockRestore();
  });
});

describe('Quitar «No contactar» (spec 111 smoke M1)', () => {
  it('an admin removes it from «Más acciones» with a required reason', async () => {
    api.role = 'admin';
    api.detail.mockResolvedValue(detail({ doNotContact: true }));
    const save = vi.spyOn(await import('../../endpoints/commercial.schema'), 'saveCommercial').mockResolvedValue({ id: '42' });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Más acciones' }));
    fireEvent.click(await screen.findByText('Quitar «No contactar»'));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'Volvió a pedir información' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Quitar «No contactar»' }).at(-1)!);
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith({ action: 'dnc_clear', accountId: '42', reason: 'Volvió a pedir información' }));
  });

  it('a seller never sees it', async () => {
    api.detail.mockResolvedValue(detail({ doNotContact: true }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Más acciones' }));
    await screen.findByText('Derivar al admin');
    expect(screen.queryByText('Quitar «No contactar»')).toBeNull();
  });
});

describe('Header shortcuts: «Cargar tarea» and «Cambiar responsable» (owner request 2026-12-06)', () => {
  it('opens «Nueva tarea» from the header button', async () => {
    // Arrange
    show();
    // Act
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar tarea' }));
    // Assert
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('keeps «Cargar tarea» disabled on someone else\'s business', async () => {
    // Arrange
    api.detail.mockResolvedValue({ ...detail(), canModify: false, canAddNote: false });
    // Act
    show();
    // Assert
    expect((await screen.findByRole('button', { name: 'Cargar tarea' }) as HTMLButtonElement).disabled).toBe(true);
  });

  const adminDetail = () => ({ ...detail({ assignedUserEmail: 'seller@example.com' }), users: [{ email: 'seller@example.com', displayName: 'Ana', role: 'user' }, { email: 'beto@example.com', displayName: 'Beto', role: 'user' }] });

  it('an admin changes the responsible from «Más acciones», saving only that field', async () => {
    // Arrange
    api.role = 'admin';
    api.detail.mockResolvedValue(adminDetail());
    const save = vi.spyOn(await import('../../endpoints/commercial.schema'), 'saveCommercial').mockResolvedValue({ id: '42' });
    show();
    // Act
    fireEvent.click(await screen.findByRole('button', { name: 'Más acciones' }));
    fireEvent.click(await screen.findByText('Cambiar responsable'));
    const dialog = await screen.findByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Cambiar responsable' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Responsable' }), { target: { value: 'beto@example.com' } });
    fireEvent.click(submit);
    // Assert
    await waitFor(() => expect(save).toHaveBeenCalledWith({ action: 'account_save', id: '42', nombre: 'Hotel Sol', assignedUserEmail: 'beto@example.com' }));
    save.mockRestore();
  });

  it('an admin opens it from «Cambiar» in the Responsable card too', async () => {
    // Arrange
    api.role = 'admin';
    api.detail.mockResolvedValue(adminDetail());
    show();
    // Act
    const card = await screen.findByRole('region', { name: 'Responsable' });
    fireEvent.click(within(card).getByRole('button', { name: 'Cambiar' }));
    // Assert
    expect(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Responsable' })).toBeTruthy();
  });

  it('a seller sees neither entry point', async () => {
    // Arrange + Act
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Más acciones' }));
    await screen.findByText('Derivar al admin');
    // Assert
    expect(screen.queryByText('Cambiar responsable')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Responsable' })).queryByRole('button', { name: 'Cambiar' })).toBeNull();
  });
});

describe('BusinessRecord (phone)', () => {
  it('renders the full header, the tabs and a hidden compact header and bar', async () => {
    api.phone = true;
    show();
    expect(await screen.findByRole('tab', { name: 'Historia' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Tareas (2)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Datos' }));
    expect(screen.getByRole('tab', { name: 'Datos', selected: true })).toBeTruthy();
    // The compact header and the bottom bar exist but stay hidden until the page scrolls.
    expect(document.querySelectorAll('[aria-hidden="true"][inert]').length).toBeGreaterThanOrEqual(2);
  });
});

describe('BusinessRecord layout change (smoke 3 m8)', () => {
  it('keeps an open composer and what was chosen in it when the window crosses the phone breakpoint', async () => {
    // Arrange
    const listeners: ((event: { matches: boolean }) => void)[] = [];
    window.matchMedia = vi.fn().mockImplementation(query => ({ get matches() { return api.phone && query.includes('max-width'); }, media: query,
      addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => listeners.push(listener), removeEventListener() {}, addListener: (listener: (event: { matches: boolean }) => void) => listeners.push(listener), removeListener() {} }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'WhatsApp' }));
    fireEvent.change(await screen.findByLabelText('Destinatario elegido'), { target: { value: 'Carlos' } });
    // Act
    api.phone = true;
    listeners.forEach(listener => listener({ matches: true }));
    // Assert
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).toBeTruthy());
    expect((screen.getByLabelText('Destinatario elegido') as HTMLInputElement).value).toBe('Carlos');
  });
});

