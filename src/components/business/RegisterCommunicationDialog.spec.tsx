import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CrmApiError } from '../../helpers/apiClient';

const api = vi.hoisted(() => ({ register: vi.fn(), success: vi.fn() }));
vi.mock('../../endpoints/business_communication_POST.schema', () => ({ registerCommunication: api.register }));
vi.mock('../../helpers/crmFeedback', () => ({ crmSuccess: api.success }));
import { RegisterCommunicationDialog, savedSummary, type RegisterTarget } from './RegisterCommunicationDialog';

const target: RegisterTarget = { id: '42', code: 'H42', name: 'Hotel Sol', person: 'Carlos (dueño)', status: 'contacted', verified: true, noAnswerStreak: 0 };
const show = (props: Partial<React.ComponentProps<typeof RegisterCommunicationDialog>> = {}) => {
  const onClose = vi.fn(), onReload = vi.fn();
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}><RegisterCommunicationDialog target={target} onClose={onClose} onReload={onReload} {...props}/></QueryClientProvider></MantineProvider>);
  return { onClose, onReload };
};
const save = () => screen.getByRole('button', { name: /^(Guardar|Reintentar)$/ });

beforeEach(() => { window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('RegisterCommunicationDialog', () => {
  it('starts with «Otro» on a business without phone and says why Guardar is off (smoke N16)', () => {
    show({ phoneless: true });
    expect(screen.getByRole('button', { name: 'Otro', pressed: true })).toBeTruthy();
    expect(screen.getByText('Para guardar: elegí qué pasó.')).toBeTruthy();
  });

  it('offers Instagram and starts with it on a business with Instagram and no phone (owner decision N16)', () => {
    show({ phoneless: true, instagram: true });
    expect(screen.getByRole('button', { name: 'Instagram', pressed: true })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Otro', pressed: false })).toBeTruthy();
  });

  it('preselects Llamada when opened from Llamar and needs an outcome before saving', () => {
    // Arrange + Act
    show({ openedFrom: 'call' });
    // Assert
    expect(screen.getByRole('button', { name: 'Llamada', pressed: true })).toBeTruthy();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it('applies the default next step of the outcome and sends one requestKey with the plan', async () => {
    // Arrange
    api.register.mockResolvedValue({ status: 'contacted', previousStatus: 'contacted', createdTask: { id: 't1', title: 'Volver a llamar', dueDate: '2026-12-03' } });
    const { onClose } = show({ openedFrom: 'call', fromTaskId: 't9' });
    // Act
    fireEvent.click(screen.getByRole('button', { name: 'No atendió' }));
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: '  sin señal ' } });
    fireEvent.click(save());
    // Assert
    expect(screen.getByRole('button', { name: 'Mañana', pressed: true })).toBeTruthy();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.register).toHaveBeenCalledWith(expect.objectContaining({ accountId: '42', how: 'call', outcome: 'no_answer', next: { kind: 'preset', choice: 'tomorrow' }, note: 'sin señal', fromTaskId: 't9', expectedStatus: 'contacted', requestKey: expect.any(String) }));
  });

  it('keeps everything on error and retries with the same requestKey', async () => {
    // Arrange
    api.register.mockRejectedValueOnce(new CrmApiError('No sabemos si se guardó. Reintentá.', 0)).mockResolvedValueOnce({ status: 'interested', previousStatus: 'contacted', createdTask: null });
    const { onClose } = show();
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Le interesa' }));
    fireEvent.change(screen.getByLabelText('Nota (opcional)'), { target: { value: 'quiere precios' } });
    // Act
    fireEvent.click(save());
    // Assert
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect((screen.getByLabelText('Nota (opcional)') as HTMLTextAreaElement).value).toBe('quiere precios');
    expect(api.register).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.register.mock.calls[1]![0].requestKey).toBe(api.register.mock.calls[0]![0].requestKey);
  });

  it('offers «Cargar lo último» on a 409', async () => {
    api.register.mockRejectedValue(new CrmApiError('El negocio cambió mientras lo editabas.', 409));
    const { onReload } = show({ openedFrom: 'whatsapp' });
    fireEvent.click(screen.getByRole('button', { name: 'Hablamos' }));
    fireEvent.click(save());
    fireEvent.click(await screen.findByRole('button', { name: 'Cargar lo último' }));
    expect(onReload).toHaveBeenCalled();
  });

  it('explains Aceptó (pending admin) and only offers no answer / talked while sold_pending', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'En persona' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aceptó' }));
    expect(screen.getAllByText(/Falta que empiece en Hospeda/).length).toBeGreaterThan(0);
    cleanup();
    show({ target: { ...target, status: 'sold_pending' } });
    expect(screen.queryByRole('button', { name: 'Le interesa' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Hablamos' })).toBeTruthy();
  });
});

describe('savedSummary', () => {
  it('tells the resulting status and the scheduled task', () => {
    expect(savedSummary({ result: { status: 'interested', previousStatus: 'contacted', createdTask: { id: 't', title: 'Llamar', dueDate: '2026-12-04' } } as never })).toBe('Quedó Interesado · Te agendamos “Llamar” para el vie 4/12.');
    expect(savedSummary({ result: { status: 'contacted', previousStatus: 'contacted', createdTask: null } as never })).toBe('El estado no cambió.');
  });
});
