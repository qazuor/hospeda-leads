import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CrmApiError } from '../helpers/apiClient';

const api = vi.hoisted(() => ({ similar: vi.fn(), save: vi.fn(), request: vi.fn(), settings: vi.fn(), role: 'user' }));
vi.mock('../endpoints/business_duplicate_check.schema', async original => ({ ...await original<typeof import('../endpoints/business_duplicate_check.schema')>(), findSimilarBusinesses: api.similar }));
vi.mock('../endpoints/commercial.schema', async original => ({ ...await original<typeof import('../endpoints/commercial.schema')>(), saveCommercial: api.save }));
vi.mock('../endpoints/business_requests.schema', () => ({ saveBusinessRequest: api.request }));
vi.mock('../endpoints/settings_GET.schema', () => ({ getSettings: api.settings }));
vi.mock('../helpers/useDebounce', () => ({ useDebounce: <T,>(value: T) => value }));
vi.mock('../helpers/crmFeedback', () => ({ crmSuccess: vi.fn() }));
vi.mock('../helpers/useAuth', () => ({ useAuth: () => ({ authState: { type: 'authenticated', user: { id: 3, email: 'seller@example.com', role: api.role, displayName: 'Ana' } } }) }));
import BusinessNewPage from './business-new';

const other = { id: '7', code: 'H7', name: 'Hostería del Río', city: 'Colón', relation: 'other', score: 92, reason: 'name', ownerName: 'Marta', doNotContact: false };
const show = (entry = '/accounts/new') => render(<MantineProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={[entry]}><Routes><Route path="/accounts/new" element={<BusinessNewPage/>}/><Route path="/accounts/:id" element={<p>Ficha abierta</p>}/></Routes></MemoryRouter></QueryClientProvider></MantineProvider>);
const search = () => screen.getByLabelText('Nombre, teléfono o Instagram');
const fillForm = () => {
  fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Hotel Nuevo' } });
  fireEvent.change(screen.getByLabelText('Ciudad *'), { target: { value: 'Colón' } });
  fireEvent.change(screen.getByLabelText('Rubro *'), { target: { value: (screen.getByLabelText('Rubro *') as HTMLSelectElement).options[1]!.value } });
};

beforeEach(() => {
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  api.role = 'user';
  api.settings.mockResolvedValue({ cities: [{ id: '1', name: 'Colón' }] });
  api.similar.mockResolvedValue({ candidates: [], blocked: false, blockReason: null });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Agregar negocio', () => {
  it('prefills the search from ?telefono= and searches by phone', async () => {
    show('/accounts/new?telefono=3447421180');
    expect((search() as HTMLInputElement).value).toBe('3447421180');
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: '3447421180' }, expect.anything()));
  });

  it('blocks a duplicate of another seller without naming her and asks for it with a requestKey', async () => {
    // Arrange
    api.similar.mockResolvedValue({ candidates: [other], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.' });
    api.request.mockResolvedValue({ id: 'r1', status: 'pending' });
    show();
    // Act
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    // Assert
    expect(await screen.findByText('Ya existe «Hostería del Río» en Colón.')).toBeTruthy();
    expect(screen.getByText(/a cargo de otro vendedor/)).toBeTruthy();
    expect(screen.queryByText(/Marta/)).toBeNull();
    expect((screen.getByRole('button', { name: /^Crear/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Pedir que me lo pasen' }));
    await waitFor(() => expect(api.request).toHaveBeenCalledWith({ action: 'create', accountId: '7', kind: 'transfer', requestKey: expect.any(String) }));
    expect(await screen.findByText('Pedido enviado')).toBeTruthy();
  });

  it('creates a new business with one requestKey and opens its record', async () => {
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Nuevo” nuevo' }));
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Nuevo');
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'account_save', nombre: 'Hotel Nuevo', ciudad: 'Colón', requestKey: expect.any(String) }));
    expect(api.save.mock.calls[0]![0]).not.toHaveProperty('confirmDuplicate');
  });

  it('returns a seller to the candidates on a 409 DUPLICATE_BLOCKED', async () => {
    api.save.mockRejectedValue(new CrmApiError('Ya existe un negocio parecido.', 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: true }));
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    expect(await screen.findByRole('button', { name: 'Pedir que me lo pasen' })).toBeTruthy();
    expect(screen.getByText('Ya existe un negocio parecido.')).toBeTruthy();
    // A different search starts a new attempt: the form offers «Crear negocio», not «Reintentar».
    fireEvent.change(search(), { target: { value: 'Hotel Otro' } });
    await waitFor(() => expect((screen.getByRole('button', { name: 'Crear “Hotel Otro” nuevo' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Otro” nuevo' }));
    expect(screen.getByRole('button', { name: 'Crear negocio' })).toBeTruthy();
  });

  it('prefills the name from a new search after going back, but keeps edits when the search did not change', async () => {
    // Arrange
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Uno' } });
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Uno” nuevo' }));
    fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Hotel Uno SRL' } });
    // Act: back with the same search keeps the edit
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear “Hotel Uno” nuevo' }));
    // Assert
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Uno SRL');
    // Act: back and search another business (e.g. after a blocked attempt)
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    fireEvent.change(search(), { target: { value: 'Hotel Dos' } });
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: 'Hotel Dos' }, expect.anything()));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Crear “Hotel Dos” nuevo' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Dos” nuevo' }));
    // Assert: the form follows the new search instead of the stale name
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Dos');
  });

  it('lets an admin create anyway with confirmDuplicate', async () => {
    api.role = 'admin';
    api.similar.mockResolvedValue({ candidates: [other], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.' });
    api.save.mockRejectedValueOnce(new CrmApiError('Ya existe un negocio parecido.', 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: false })).mockResolvedValueOnce({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    expect(await screen.findByText(/a cargo de Marta/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear igual' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save.mock.calls[1]![0]).toMatchObject({ confirmDuplicate: true });
    expect(api.save.mock.calls[1]![0].requestKey).toBe(api.save.mock.calls[0]![0].requestKey);
  });
});
