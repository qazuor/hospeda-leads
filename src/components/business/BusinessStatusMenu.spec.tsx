import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SELLER_STATUS_LOCKED } from '../../helpers/businessStatus';
import { nextBusinessDay } from '../../helpers/crmDates';
import { localDay } from '../../helpers/workDates';

const api = vi.hoisted(() => ({ change: vi.fn(), success: vi.fn() }));
vi.mock('../../endpoints/business_status_POST.schema', () => ({ changeBusinessStatus: api.change }));
vi.mock('../../helpers/crmFeedback', () => ({ crmSuccess: api.success }));
import { BusinessStatusMenu, defaultSaleSeller, retakeValue, type StatusTarget } from './BusinessStatusMenu';

const target: StatusTarget = { id: '42', code: 'H42', name: 'Hotel Sol', status: 'contacted' };
const show = (props: Partial<React.ComponentProps<typeof BusinessStatusMenu>> = {}) =>
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}><BusinessStatusMenu target={target} admin={false} {...props}/></QueryClientProvider></MantineProvider>);
const openSheet = () => fireEvent.click(screen.getByRole('button', { name: /Cambiar estado/ }));

// Phone layout (M6): the options are plain buttons in a bottom sheet.
beforeEach(() => { window.matchMedia = vi.fn().mockImplementation(query => ({ matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('defaultSaleSeller', () => {
  it('uses the responsible only when it is an offered seller', () => {
    const sellers = [{ email: 'ana@example.com', displayName: 'Ana', role: 'user' as const }];
    expect(defaultSaleSeller({ sellers, responsibleEmail: 'ana@example.com' })).toBe('ana@example.com');
    expect(defaultSaleSeller({ sellers, responsibleEmail: 'boss@example.com' })).toBe('');
    expect(defaultSaleSeller({ sellers, responsibleEmail: null })).toBe('');
  });
});

describe('retakeValue', () => {
  it('builds the retake of «No le interesa»', () => {
    expect(retakeValue({ choice: 'never', date: '' })).toBe('never');
    expect(retakeValue({ choice: 'in_3_months', date: '' })).toEqual({ kind: 'preset', choice: 'in_3_months' });
    expect(retakeValue({ choice: 'pick', date: '' })).toBeNull();
    expect(retakeValue({ choice: 'pick', date: '2027-03-01' })).toEqual({ kind: 'date', date: '2027-03-01' });
  });
});

describe('BusinessStatusMenu (desktop)', () => {
  it('opens the menu from the chip (regression: an undefined onClick erased the menu handler)', async () => {
    window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    show();
    fireEvent.click(screen.getByRole('button', { name: /Cambiar estado/ }));
    expect(await screen.findByRole('menuitem', { name: 'Interesado' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Cliente' })).toBeNull();
  });
});

describe('BusinessStatusMenu', () => {
  it('is only a chip when read-only', () => {
    show({ readOnly: true });
    expect(screen.queryByRole('button', { name: /Cambiar estado/ })).toBeNull();
  });

  it('changes to Interesado with the expected status', async () => {
    api.change.mockResolvedValue({ status: 'interested', createdTask: null });
    show();
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Interesado' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith({ accountId: '42', expectedStatus: 'contacted', status: 'interested' }));
  });

  it('never offers Cliente to a seller', async () => {
    show();
    openSheet();
    await screen.findByRole('button', { name: 'Interesado' });
    expect(screen.queryByRole('button', { name: 'Cliente' })).toBeNull();
  });

  it('locks a seller out of Vendido · por confirmar', async () => {
    show({ target: { ...target, status: 'sold_pending' } });
    openSheet();
    expect(await screen.findByText(SELLER_STATUS_LOCKED)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Interesado' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('lets an admin set Cliente', async () => {
    api.change.mockResolvedValue({ status: 'client', createdTask: null });
    show({ admin: true, target: { ...target, status: 'sold_pending' } });
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente' }));
    // Owner decision N7: Cliente asks first; from Vendido · por confirmar there is no «Registrar la venta» (the pending sale is confirmed).
    expect(api.change).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Registrar la venta')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como Cliente' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith(expect.objectContaining({ status: 'client' })));
    expect(api.change.mock.calls[0][0].sale).toBeUndefined();
  });

  it('offers neither Vendido nor «Registrar la venta» to an admin on En prueba (spec 113)', async () => {
    api.change.mockResolvedValue({ status: 'client', createdTask: null });
    show({ admin: true, target: { ...target, status: 'trial' } });
    openSheet();
    expect(screen.queryByRole('button', { name: 'Vendido' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente' }));
    expect(screen.queryByLabelText('Registrar la venta')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como Cliente' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith(expect.objectContaining({ status: 'client', expectedStatus: 'trial' })));
    expect(api.change.mock.calls[0][0].sale).toBeUndefined();
  });

  it('rejects the sale with a reason and «¿Cuándo retomar?» when the admin leaves Vendido · por confirmar (M-B)', async () => {
    api.change.mockResolvedValue({ status: 'contacted', createdTask: null, saleId: '3' });
    show({ admin: true, target: { ...target, status: 'sold_pending' } });
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Contactado' }));
    const submit = screen.getByRole('button', { name: 'Rechazar venta' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Motivo del rechazo'), { target: { value: 'Se cargó por error' } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.change).toHaveBeenCalledTimes(1));
    expect(api.change.mock.calls[0][0]).toEqual({ accountId: '42', expectedStatus: 'sold_pending', status: 'contacted', reason: 'Se cargó por error', retakeOn: nextBusinessDay({ today: localDay() }) });
  });

  const users = [{ email: 'ana@example.com', displayName: 'Ana', role: 'user' as const }, { email: 'boss@example.com', displayName: 'Admin', role: 'admin' as const }, { email: 'beto@example.com', displayName: 'Beto', role: 'user' as const }];
  it('sets Cliente without a sale by default (owner decision N7)', async () => {
    api.change.mockResolvedValue({ status: 'client', createdTask: null, saleId: null });
    show({ admin: true, users, responsibleEmail: 'ana@example.com' });
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente' }));
    expect((screen.getByLabelText('Registrar la venta') as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como Cliente' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledTimes(1));
    expect(api.change.mock.calls[0][0]).toEqual({ accountId: '42', expectedStatus: 'contacted', status: 'client' });
  });

  it('records the sale for the chosen seller, defaulting to the responsible and offering sellers only', async () => {
    api.change.mockResolvedValue({ status: 'client', createdTask: null, saleId: '9' });
    show({ admin: true, users, responsibleEmail: 'ana@example.com' });
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'Cliente' }));
    fireEvent.click(screen.getByLabelText('Registrar la venta'));
    const select = screen.getByLabelText('¿Quién hizo la venta?') as HTMLSelectElement;
    expect(select.value).toBe('ana@example.com');
    expect([...select.options].map(o => o.textContent)).toEqual(['Elegí una vendedora', 'Ana', 'Beto']);
    fireEvent.change(select, { target: { value: 'beto@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como Cliente' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledTimes(1));
    expect(api.change.mock.calls[0][0]).toEqual({ accountId: '42', expectedStatus: 'contacted', status: 'client', sale: { sellerEmail: 'beto@example.com' } });
  });

  it('asks when to retake «No le interesa» and sends the reason', async () => {
    api.change.mockResolvedValue({ status: 'not_interested', createdTask: null });
    show();
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: 'No le interesa' }));
    fireEvent.click(await screen.findByRole('button', { name: 'En 6 meses' }));
    fireEvent.change(screen.getByLabelText('Motivo (opcional)'), { target: { value: ' cierra en invierno ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(api.change).toHaveBeenCalledWith(expect.objectContaining({ status: 'not_interested', retake: { kind: 'preset', choice: 'in_6_months' }, reason: 'cierra en invierno' })));
  });

  it('confirms Vendido before creating the pending sale and keeps the dialog on error', async () => {
    api.change.mockRejectedValueOnce(new Error('No se pudo guardar.'));
    show();
    openSheet();
    fireEvent.click(await screen.findByRole('button', { name: /^Vendido/ }));
    expect(api.change).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar como vendido' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});
