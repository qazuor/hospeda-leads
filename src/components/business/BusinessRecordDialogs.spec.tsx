import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { CallDialog, callablePhones } from './BusinessRecordDialogs';

beforeEach(() => { window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('callablePhones', () => {
  it('lists the business phone, WhatsApp and live people phones without repeats', () => {
    // Arrange
    const account = { telefono: '+54 3442 123456', whatsapp: '543442123456' };
    const contacts = [{ id: 1, name: 'Ana', position: 'Dueña', phone: '3442 999999' }, { id: 2, name: 'Bea', position: null, phone: '3442 888888', deletedAt: new Date() }];
    // Act
    const phones = callablePhones({ account, contacts });
    // Assert
    expect(phones.map(p => p.label)).toEqual(['Teléfono del negocio', 'Ana (dueña)']);
  });
});

describe('CallDialog', () => {
  it('shows each number with a dial link and «Seguir» opens Registrar comunicación', () => {
    // Arrange
    const onRegister = vi.fn();
    render(<MantineProvider><CallDialog name="Hotel Sol" code="H42" phones={[{ key: 'telefono', label: 'Teléfono del negocio', phone: '+54 3442 123456' }]} onRegister={onRegister} onClose={vi.fn()}/></MantineProvider>);
    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }));
    // Assert
    expect(screen.getByText('+54 3442 123456')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Llamar' }).getAttribute('href')).toBe('tel:+543442123456');
    expect(screen.getByText(/Marcá el número desde tu celular/)).toBeTruthy();
    expect(onRegister).toHaveBeenCalledTimes(1);
  });
});
