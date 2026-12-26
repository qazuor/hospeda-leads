import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DetailOutput } from '../../../endpoints/admin_hospeda_links.schema';
import { HospedaLinkPanel } from './HospedaLinkPanel';

const api = vi.hoisted(() => ({ detail: vi.fn(), decide: vi.fn() }));
vi.mock('../../../endpoints/admin_hospeda_links.schema', async original => ({ ...(await original<object>()), getHospedaLink: api.detail, decideHospedaLink: api.decide }));

const detail: DetailOutput = {
  link: { id: '1', version: 1, status: 'suggested', userId: 'u1', vertical: 'accommodation', listingName: 'Cabañas Río', userName: 'Marta', city: 'Colón', contact: { email: null, phone: null },
    plan: { name: null, cycle: null }, trial: { status: null, endsAt: null }, firstPaymentAt: null, subscriptionStatus: null,
    candidates: [{ accountId: '7', code: 'H7', name: 'Cabañas del Río', city: 'Colón', score: 80, reasons: ['name'] }, { accountId: '8', code: 'H8', name: 'Río Grande', city: null, score: 40, reasons: ['name'] }],
    account: null, attribution: null, sellerEmail: null, sellerName: null, commissionBase: 'list', fichaCompleta: false, note: null, decidedAt: null, decidedByName: null, updatedAt: new Date(), closed: false },
  hospeda: { user: null, listings: [], client: null, payments: 0 }, account: null, sellers: [],
  businesses: [{ id: '7', status: 'contacted', archived: false, rubros: ['Alojamiento'], city: 'Colón', address: 'San Martín 123', phone: '3447 111111', whatsapp: null, email: 'rio@example.test',
    people: [{ name: 'Marta Dueña', position: 'Dueña', phone: '3447 222222', email: null }], responsibleName: 'Ana' }],
};
beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  api.detail.mockResolvedValue(detail);
  render(<MantineProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><HospedaLinkPanel linkId="1"/></MemoryRouter></QueryClientProvider></MantineProvider>);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('HospedaLinkPanel candidates', () => {
  it('shows phone, address and person of a candidate before picking it', async () => {
    const option = (await screen.findByText('H7 · Cabañas del Río')).closest('label')!;
    for (const text of ['3447 111111', 'San Martín 123, Colón', 'Marta Dueña (Dueña) · 3447 222222', 'rio@example.test', 'Ana']) expect(within(option).getByText(text)).toBeTruthy();
    expect((within(option).getByRole('radio') as HTMLInputElement).checked).toBe(false);
  });
  it('opens the record of each candidate in a new tab without choosing it', async () => {
    const record = await screen.findByRole('link', { name: 'Ver ficha de H7 (pestaña nueva)' });
    expect([record.getAttribute('href'), record.getAttribute('target')]).toEqual(['/accounts/7', '_blank']);
    fireEvent.click(record);
    await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(1));
    expect((within(record.closest('label')!).getByRole('radio') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('link', { name: 'Ver ficha de H8 (pestaña nueva)' }).getAttribute('href')).toBe('/accounts/8');
  });
});
