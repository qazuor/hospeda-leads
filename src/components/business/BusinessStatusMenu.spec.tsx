import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SELLER_STATUS_LOCKED } from '../../helpers/businessStatus';

const api = vi.hoisted(() => ({ change: vi.fn(), success: vi.fn() }));
vi.mock('../../endpoints/business_status_POST.schema', () => ({ changeBusinessStatus: api.change }));
vi.mock('../../helpers/crmFeedback', () => ({ crmSuccess: api.success }));
import { BusinessStatusMenu, retakeValue, type StatusTarget } from './BusinessStatusMenu';

const target: StatusTarget = { id: '42', code: 'H42', name: 'Hotel Sol', status: 'contacted' };
const show = (props: Partial<React.ComponentProps<typeof BusinessStatusMenu>> = {}) =>
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}><BusinessStatusMenu target={target} admin={false} {...props}/></QueryClientProvider></MantineProvider>);
const openSheet = () => fireEvent.click(screen.getByRole('button', { name: /Cambiar estado/ }));

// Phone layout (M6): the options are plain buttons in a bottom sheet.
beforeEach(() => { window.matchMedia = vi.fn().mockImplementation(query => ({ matches: query.includes('max-width'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
    await waitFor(() => expect(api.change).toHaveBeenCalledWith(expect.objectContaining({ status: 'client' })));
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
