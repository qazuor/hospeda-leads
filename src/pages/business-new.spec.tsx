import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const other = { id: '7', code: 'H7', name: 'Hostería del Río', city: 'Colón', relation: 'other', score: 92, reason: 'name', nameMatch: true, ownerName: 'Marta', doNotContact: false };
const samePhone = { ...other, id: '8', code: 'H8', name: 'Cabañas del Río', score: 100, reason: 'phone', nameMatch: false };
const NAME_BLOCK = 'No podés crearlo: “Hostería del Río” (H7, Colón) tiene un nombre casi igual en la misma ciudad. Si es el mismo, pedí que te lo pasen.';
const show = (entry = '/accounts/new') => render(<MantineProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter initialEntries={[entry]}><Routes><Route path="/accounts/new" element={<BusinessNewPage/>}/><Route path="/accounts/:id" element={<p>Ficha abierta</p>}/></Routes></MemoryRouter></QueryClientProvider></MantineProvider>);
const search = () => screen.getByLabelText('Nombre, teléfono o Instagram');
/** Owner decision N1: step 1 asks for the city with the search. */
const pickCity = (value = 'Colón') => fireEvent.change(screen.getByLabelText('Ciudad'), { target: { value } });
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
  api.similar.mockResolvedValue({ candidates: [], blocked: false, blockReason: null, requestable: false });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Agregar negocio', () => {
  it('prefills the search from ?telefono= and searches by phone', async () => {
    show('/accounts/new?telefono=3447421180');
    expect((search() as HTMLInputElement).value).toBe('3447421180');
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: '3447421180' }, expect.anything()));
  });

  it('opens from the user script with the phone searched, the name prefilled in the form, and never submits by itself', async () => {
    show('/accounts/new?nombre=Hoster%C3%ADa%20del%20R%C3%ADo&telefono=%2B5493442453797');
    expect((search() as HTMLInputElement).value).toBe('+5493442453797');
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: '+5493442453797' }, expect.anything()));
    pickCity();
    await waitFor(() => expect((screen.getByRole('button', { name: /^Crear/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    expect((await screen.findByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hostería del Río');
    expect((screen.getByLabelText('WhatsApp o celular') as HTMLInputElement).value).toBe('+5493442453797');
    expect(api.save).not.toHaveBeenCalled();
  });

  it('asks for the city in step 1, searches with it and carries it into the form (owner decision N1)', async () => {
    // Arrange: the server blocks the same-city «casi igual» name only once it knows the city.
    api.similar.mockImplementation(async (input: { q: string; city?: string }) => input.city === 'Colón'
      ? { candidates: [other], blocked: true, blockReason: NAME_BLOCK, requestable: true }
      : { candidates: [{ ...other, nameMatch: true }], blocked: false, blockReason: null, requestable: false });
    show();
    // Act: a name without city lists the match but asks for the city
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: 'Hosteria del Rio' }, expect.anything()));
    const create = () => screen.getByRole('button', { name: /^Crear/ }) as HTMLButtonElement;
    await waitFor(() => expect(create().disabled).toBe(true));
    expect(screen.queryByText(NAME_BLOCK)).toBeNull();
    // Act: with the city, the block shows in step 1, before the form
    pickCity();
    expect(await screen.findByText(NAME_BLOCK)).toBeTruthy();
    expect(api.similar).toHaveBeenCalledWith({ q: 'Hosteria del Rio', city: 'Colón' }, expect.anything());
    expect(create().disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Es otro negocio, pedirle al admin' })).toBeTruthy();
  });

  it('carries the city of step 1 into the form', async () => {
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Nuevo” nuevo' }));
    expect((screen.getByLabelText('Ciudad *') as HTMLInputElement).value).toBe('Colón');
  });

  it('blocks a duplicate of another seller without naming her and asks for it with a requestKey', async () => {
    // Arrange
    api.similar.mockResolvedValue({ candidates: [other], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.', requestable: true });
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

  it('shows the pending state instead of «Reintentar» when it was already requested (smoke N2)', async () => {
    api.similar.mockResolvedValue({ candidates: [other], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.', requestable: true });
    api.request.mockRejectedValue(new CrmApiError('Ya pediste este negocio. Un admin lo está revisando.', 409, { code: 'REQUEST_PENDING' }));
    show();
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Pedir que me lo pasen' }));
    expect(await screen.findByText('Ya lo pediste: un admin lo está revisando')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });

  it('hides «Al pedirlo, un admin decide» when the match is already hers (smoke N1)', async () => {
    api.similar.mockResolvedValue({ candidates: [{ ...other, relation: 'mine' }], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.', requestable: false });
    show();
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    expect(await screen.findByText('Ya existe «Hostería del Río» en Colón.')).toBeTruthy();
    expect(screen.queryByText(/Al pedirlo, un admin decide/)).toBeNull();
  });

  it('offers the catalog roles for the person, like the person editor (smoke N3)', async () => {
    api.settings.mockResolvedValue({ cities: [{ id: '1', name: 'Colón' }], contactPositions: ['Propietario/a', 'Encargado/a'] });
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Nuevo” nuevo' }));
    fillForm();
    fireEvent.change(screen.getByLabelText('Nombre de la persona (opcional)'), { target: { value: 'Carla' } });
    const role = screen.getByLabelText('Cargo (opcional)') as HTMLSelectElement;
    await waitFor(() => expect([...role.options].map(o => o.textContent)).toEqual(['Sin cargo', 'Propietario/a', 'Encargado/a']));
    fireEvent.change(role, { target: { value: 'Encargado/a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ personName: 'Carla', personRole: 'Encargado/a' })));
  });

  it('creates a new business with one requestKey and opens its record', async () => {
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Nuevo” nuevo' }));
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Nuevo');
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'account_save', nombre: 'Hotel Nuevo', ciudad: 'Colón', requestKey: expect.any(String) }));
    expect(api.save.mock.calls[0]![0]).not.toHaveProperty('confirmDuplicate');
  });

  it('saves «WhatsApp o celular» in whatsapp and the optional «Teléfono fijo» in telefono (wa.me keeps the 9)', async () => {
    // Arrange
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Nuevo” nuevo' }));
    fillForm();
    // Act
    fireEvent.change(screen.getByLabelText('WhatsApp o celular'), { target: { value: '3447 421180' } });
    fireEvent.change(screen.getByLabelText('Teléfono fijo (opcional)'), { target: { value: '03447 42 1100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    // Assert
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ whatsapp: '3447 421180', telefono: '03447 42 1100' })));
  });

  it('returns a seller to the candidates on a 409 DUPLICATE_BLOCKED', async () => {
    api.save.mockRejectedValue(new CrmApiError('Ya existe un negocio parecido.', 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: true }));
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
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

  it('says why a create is blocked and lets the seller ask the admin to create it with the form she filled', async () => {
    // Arrange
    api.save.mockRejectedValue(new CrmApiError(NAME_BLOCK, 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: true }));
    api.request.mockResolvedValue({ id: 'r9', status: 'pending' });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    // Assert: which business, its code and city, and what matched
    expect(await screen.findByText(NAME_BLOCK)).toBeTruthy();
    expect(screen.getByText('92% parecido')).toBeTruthy();
    expect(screen.queryByText(/Marta/)).toBeNull();
    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Es otro negocio, pedirle al admin' }));
    // Owner decision N2: an optional «¿Por qué es otro negocio?» first; nothing is sent until «Enviar».
    const why = await screen.findByRole('dialog', { name: 'Es otro negocio' });
    expect(api.request).not.toHaveBeenCalled();
    fireEvent.change(within(why).getByLabelText('¿Por qué es otro negocio? (opcional)'), { target: { value: '  Otra dirección, otro dueño ' } });
    fireEvent.click(within(why).getByRole('button', { name: 'Enviar' }));
    // Assert
    await waitFor(() => expect(api.request).toHaveBeenCalledWith({ action: 'create_new', requestKey: expect.any(String), reason: 'Otra dirección, otro dueño', business: { nombre: 'Hotel Nuevo', ciudad: 'Colón', rubro: expect.any(String), whatsapp: null, telefono: null, perfilInstagram: null } }));
    expect(api.request.mock.calls[0]![0].requestKey).not.toBe(api.save.mock.calls[0]![0].requestKey);
    expect(await screen.findByText('Pedido enviado al admin. Te avisamos en Inicio cuando responda.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Es otro negocio, pedirle al admin' })).toBeNull();
  });

  it('blocked by the search: «Es otro negocio» opens the form first and sends it to the admin, keeping it on error', async () => {
    // Arrange
    api.similar.mockResolvedValue({ candidates: [samePhone], blocked: true, blockReason: 'No podés crearlo: “Cabañas del Río” (H8, Colón) tiene el mismo teléfono. Si es el mismo, pedí que te lo pasen.', requestable: true });
    api.request.mockRejectedValueOnce(new Error('No se pudo guardar el pedido.')).mockResolvedValueOnce({ id: 'r10', status: 'pending' });
    show('/accounts/new?telefono=3447421180');
    expect(await screen.findByText(/tiene el mismo teléfono/)).toBeTruthy();
    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Es otro negocio, pedirle al admin' }));
    // Assert: step 2 in «pedirle al admin» mode, with the phone of the search
    expect(screen.getByRole('heading', { name: 'Pedirle al admin que lo cree' })).toBeTruthy();
    expect((screen.getByLabelText('WhatsApp o celular') as HTMLInputElement).value).toBe('3447421180');
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Pedirle al admin' }));
    // The reason is optional: «Enviar» with it empty sends no reason; on error the dialog stays with «Reintentar» and the same request.
    const why = await screen.findByRole('dialog', { name: 'Es otro negocio' });
    fireEvent.click(within(why).getByRole('button', { name: 'Enviar' }));
    expect(await within(why).findByText('No se pudo guardar el pedido.')).toBeTruthy();
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Nuevo');
    fireEvent.click(within(why).getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(api.request).toHaveBeenCalledTimes(2));
    expect(api.request.mock.calls[1]![0]).toEqual(api.request.mock.calls[0]![0]);
    expect(api.request.mock.calls[0]![0]).toMatchObject({ action: 'create_new', business: { nombre: 'Hotel Nuevo', whatsapp: '3447421180', telefono: null } });
    expect(api.request.mock.calls[0]![0]).not.toHaveProperty('reason');
    expect(await screen.findByText('Pedido enviado al admin. Te avisamos en Inicio cuando responda.')).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
  });

  it('opens the form instead of sending a stale draft when the search changed after filling it', async () => {
    // Arrange: a draft filled for «Hotel Nuevo», then a new search that the server blocks by phone
    api.save.mockRejectedValue(new CrmApiError(NAME_BLOCK, 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: true }));
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    await screen.findByText(NAME_BLOCK);
    api.similar.mockResolvedValue({ candidates: [samePhone], blocked: true, blockReason: 'No podés crearlo: “Cabañas del Río” (H8, Colón) tiene el mismo teléfono. Si es el mismo, pedí que te lo pasen.', requestable: true });
    fireEvent.change(search(), { target: { value: '3447 421180' } });
    // Act
    fireEvent.click(await screen.findByRole('button', { name: 'Es otro negocio, pedirle al admin' }));
    // Assert: nothing sent; the form opens in «pedirle al admin» mode with the new search
    expect(screen.getByRole('heading', { name: 'Pedirle al admin que lo cree' })).toBeTruthy();
    expect((screen.getByLabelText('WhatsApp o celular') as HTMLInputElement).value).toBe('3447 421180');
    expect(api.request).not.toHaveBeenCalled();
  });

  it('offers no escape for a No contactar business with the same WhatsApp', async () => {
    api.similar.mockResolvedValue({ candidates: [{ ...samePhone, reason: 'whatsapp', doNotContact: true }], blocked: true, blockReason: 'Ese negocio pidió no ser contactado. Consultá con un administrador.', requestable: false });
    show('/accounts/new?telefono=3447421180');
    expect(await screen.findByText('Ese negocio pidió no ser contactado. Consultá con un administrador.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Es otro negocio, pedirle al admin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pedir que me lo pasen' })).toBeNull();
  });

  it('prefills the name from a new search after going back, but keeps edits when the search did not change', async () => {
    // Arrange
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Uno' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Uno” nuevo' }));
    fireEvent.change(screen.getByLabelText('Nombre *'), { target: { value: 'Hotel Uno SRL' } });
    fireEvent.change(screen.getByLabelText('Teléfono fijo (opcional)'), { target: { value: '03447 42 1100' } });
    // Act: back with the same search keeps the edit
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear “Hotel Uno” nuevo' }));
    // Assert
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Uno SRL');
    expect((screen.getByLabelText('Teléfono fijo (opcional)') as HTMLInputElement).value).toBe('03447 42 1100');
    // Act: back and search another business (e.g. after a blocked attempt)
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    fireEvent.change(search(), { target: { value: 'Hotel Dos' } });
    await waitFor(() => expect(api.similar).toHaveBeenCalledWith({ q: 'Hotel Dos', city: 'Colón' }, expect.anything()));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Crear “Hotel Dos” nuevo' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Crear “Hotel Dos” nuevo' }));
    // Assert: the form follows the new search instead of the stale name
    expect((screen.getByLabelText('Nombre *') as HTMLInputElement).value).toBe('Hotel Dos');
    expect((screen.getByLabelText('Teléfono fijo (opcional)') as HTMLInputElement).value).toBe('');
  });

  it('lets an admin create anyway with confirmDuplicate', async () => {
    api.role = 'admin';
    api.similar.mockResolvedValue({ candidates: [other], blocked: true, blockReason: 'Ya existe «Hostería del Río» en Colón.', requestable: true });
    api.save.mockRejectedValueOnce(new CrmApiError('Ya existe un negocio parecido.', 409, { code: 'DUPLICATE_BLOCKED', candidates: [other], requestable: false })).mockResolvedValueOnce({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hosteria del Rio' } });
    pickCity();
    expect(await screen.findByText(/a cargo de Marta/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Crear igual' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save.mock.calls[1]![0]).toMatchObject({ confirmDuplicate: true });
    expect(api.save.mock.calls[1]![0].requestKey).toBe(api.save.mock.calls[0]![0].requestKey);
  });

  it('lets a seller blocked only by her own business create it after «Crear igual» (owner decision «opción 4»)', async () => {
    // Arrange: the same phone is on one of her own active businesses
    const ownPhone = { ...samePhone, relation: 'mine', ownerName: undefined };
    const OWN = 'Este dato ya está en tu negocio H8 · Cabañas del Río. ¿Es otro negocio tuyo?';
    api.similar.mockResolvedValue({ candidates: [ownPhone], blocked: true, blockReason: OWN, requestable: false, confirmable: true });
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    // Act
    fireEvent.change(search(), { target: { value: '3447 421180' } });
    pickCity();
    expect(await screen.findByText(OWN)).toBeTruthy();
    // Assert: no request escape; the explicit confirmation opens the form and the create carries confirmDuplicate
    expect(screen.queryByRole('button', { name: 'Es otro negocio, pedirle al admin' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Crear igual' }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save.mock.calls[0]![0]).toMatchObject({ confirmDuplicate: true });
  });

  it('asks a seller to confirm on the form when the create hits only her own business', async () => {
    // Arrange: the search found nothing; the WhatsApp of the form is on her own business
    const OWN = 'Este dato ya está en tu negocio H8 · Cabañas del Río. ¿Es otro negocio tuyo?';
    api.save.mockRejectedValueOnce(new CrmApiError(OWN, 409, { code: 'DUPLICATE_BLOCKED', candidates: [{ ...samePhone, relation: 'mine' }], requestable: false, confirmable: true })).mockResolvedValueOnce({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    // Act
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    // Assert: she stays on the form, reads which business, and «Crear igual» resends with confirmDuplicate
    expect(await screen.findByText(`${OWN} Si es otro, tocá «Crear igual».`)).toBeTruthy();
    expect(api.save.mock.calls[0]![0]).not.toHaveProperty('confirmDuplicate');
    fireEvent.click(screen.getByRole('button', { name: 'Crear igual' }));
    expect(await screen.findByText('Ficha abierta')).toBeTruthy();
    expect(api.save.mock.calls[1]![0]).toMatchObject({ confirmDuplicate: true });
  });

  it('never offers «Crear igual» to a seller blocked by another seller\'s business', async () => {
    api.similar.mockResolvedValue({ candidates: [samePhone], blocked: true, blockReason: 'No podés crearlo: “Cabañas del Río” (H8, Colón) tiene el mismo teléfono. Si es el mismo, pedí que te lo pasen.', requestable: true, confirmable: false });
    show();
    fireEvent.change(search(), { target: { value: '3447 421180' } });
    pickCity();
    expect(await screen.findByText(/tiene el mismo teléfono/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Crear igual' })).toBeNull();
    expect((screen.getByRole('button', { name: /^Crear/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Marta/)).toBeNull();
  });

  it('drops a step-1 «Crear igual» when the WhatsApp changes on the form (review of 334c7880)', async () => {
    const OWN = 'Este dato ya está en tu negocio H8 · Cabañas del Río. ¿Es otro negocio tuyo?';
    api.similar.mockResolvedValue({ candidates: [{ ...samePhone, relation: 'mine' }], blocked: true, blockReason: OWN, requestable: false, confirmable: true });
    api.save.mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: '3447 421180' } });
    pickCity();
    expect(await screen.findByText(OWN)).toBeTruthy();
    expect(screen.getByText(OWN).closest('[role="alert"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Crear igual' }));
    fillForm();
    // Act: another WhatsApp than the one she confirmed
    fireEvent.change(screen.getByLabelText('WhatsApp o celular'), { target: { value: '3447 999999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    // Assert
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(api.save.mock.calls[0]![0]).not.toHaveProperty('confirmDuplicate');
  });

  it('drops a form «Crear igual» when a sent value changes (review of 334c7880)', async () => {
    const OWN = 'Este dato ya está en tu negocio H8 · Cabañas del Río. ¿Es otro negocio tuyo?';
    api.save.mockRejectedValueOnce(new CrmApiError(OWN, 409, { code: 'DUPLICATE_BLOCKED', candidates: [{ ...samePhone, relation: 'mine' }], requestable: false, confirmable: true })).mockResolvedValue({ id: '99', created: true });
    show();
    fireEvent.change(search(), { target: { value: 'Hotel Nuevo' } });
    pickCity();
    await screen.findByText('No encontramos negocios parecidos. Podés crearlo.');
    fireEvent.click(screen.getByRole('button', { name: /^Crear/ }));
    fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    expect(await screen.findByRole('button', { name: 'Crear igual' })).toBeTruthy();
    expect(screen.getByText(`${OWN} Si es otro, tocá «Crear igual».`).closest('[role="alert"]')).toBeNull();
    // Act
    fireEvent.change(screen.getByLabelText('WhatsApp o celular'), { target: { value: '3447 999999' } });
    // Assert: back to a plain create, without the confirmation
    expect(screen.queryByRole('button', { name: 'Crear igual' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Crear negocio' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
    expect(api.save.mock.calls[1]![0]).not.toHaveProperty('confirmDuplicate');
  });
});
