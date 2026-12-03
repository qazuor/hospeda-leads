import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { OtherBusinessDialog, OTHER_BUSINESS_REASON_MAX } from './OtherBusinessDialog';

const show = (props: Partial<React.ComponentProps<typeof OtherBusinessDialog>> = {}) => {
  const handlers = { onReason: vi.fn(), onSend: vi.fn(), onClose: vi.fn() };
  render(<MantineProvider><OtherBusinessDialog reason="" busy={false} error={null} {...handlers} {...props}/></MantineProvider>);
  return handlers;
};
beforeEach(() => { window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })); });
afterEach(cleanup);

describe('OtherBusinessDialog (owner decision N2)', () => {
  it('asks an optional reason and sends it with «Enviar»', () => {
    // Arrange
    const { onReason, onSend } = show();
    const field = screen.getByLabelText('¿Por qué es otro negocio? (opcional)') as HTMLTextAreaElement;
    // Act
    fireEvent.change(field, { target: { value: 'Otro dueño' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    // Assert
    expect(field.placeholder).toBe('Mismo nombre pero otra dirección, otro dueño…');
    expect(field.maxLength).toBe(OTHER_BUSINESS_REASON_MAX);
    expect(onReason).toHaveBeenCalledWith('Otro dueño');
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('blocks a second send while it is sending and offers «Reintentar» after an error', () => {
    const busy = show({ busy: true });
    expect((screen.getByRole('button', { name: 'Enviando…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Cancelar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.submit(screen.getByLabelText('¿Por qué es otro negocio? (opcional)').closest('form')!);
    expect(busy.onSend).not.toHaveBeenCalled();
    cleanup();
    show({ error: 'No se pudo guardar el pedido.', reason: 'Otro dueño' });
    expect(screen.getByRole('alert').textContent).toBe('No se pudo guardar el pedido.');
    expect((screen.getByLabelText('¿Por qué es otro negocio? (opcional)') as HTMLTextAreaElement).value).toBe('Otro dueño');
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });
});
