import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppLayout, usePageCrumb } from './AppLayout';

const auth = vi.hoisted(() => ({ role: 'admin' as 'admin' | 'user', name: 'Admin Test' }));
vi.mock('../helpers/useAuth', () => ({ useAuth: () => ({ authState: { type: 'authenticated', user: { id: 1, email: 'admin@example.com', displayName: auth.name, role: auth.role } }, logout: vi.fn() }) }));
vi.mock('../helpers/usePresenceHeartbeat', () => ({ usePresenceHeartbeat: vi.fn() }));
vi.mock('../helpers/useNavigationBadges', async importOriginal => ({ ...(await importOriginal<typeof import('../helpers/useNavigationBadges')>()), useNavigationBadges: () => ({ tasks: 3, inbox: 2, review: 5 }), useProfileSex: () => 'femenino' }));
vi.mock('./OnlineUsersIndicator', () => ({ OnlineUsersIndicator: ({ role }: { role: string | null }) => role === 'admin' ? '1 en línea' : null }));
vi.mock('../helpers/themeMode', () => ({ useThemeMode: () => ({ mode: 'light', switchToLightMode: vi.fn(), switchToDarkMode: vi.fn(), switchToAutoMode: vi.fn() }) }));
vi.mock('./LiveModeSwitch', () => ({ LiveModeSwitch: () => null }));
vi.mock('./ProfileDialog', () => ({ ProfileDialog: () => null }));
vi.mock('./UserscriptRequirement', () => ({ UserscriptRequirement: () => null }));

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, onchange: null, addListener: () => undefined, removeListener: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false })) as typeof window.matchMedia;
});
afterEach(() => { cleanup(); auth.role = 'admin'; auth.name = 'Admin Test'; });

/** A page whose name is available on its first render, like a business already in the query cache. */
const CachedBusiness = () => { usePageCrumb('Casa del Río'); return <main>Casa del Río</main>; };
const renderAt = (path: string) => render(<MantineProvider><MemoryRouter initialEntries={[path]}><Routes><Route element={<AppLayout/>}><Route path="/" element={<main>Inicio</main>}/><Route path="/accounts/:accountId" element={<CachedBusiness/>}/><Route path="/more" element={<main>Más</main>}/></Route></Routes></MemoryRouter></MantineProvider>);

describe('AppLayout (spec 111 §Navegación)', () => {
  it('titles the tab with the page crumb, like the business name (smoke N19)', () => {
    renderAt('/accounts/7');
    expect(document.title).toBe('Casa del Río · Hospeda CRM');
  });

  it('shows the mockup sidebar in order with Administración before Ayuda for admins', () => {
    // Arrange / Act
    renderAt('/');
    // Assert
    const sidebar = within(screen.getByRole('navigation', { name: 'Navegación principal' }));
    expect(sidebar.getAllByRole('link').map(link => link.textContent)).toEqual(['Inicio', 'Mis negocios', 'Mis tareas3', 'Bandeja2', 'Material', 'Ganancias', 'Mis estadísticas', 'Administración5', 'Ayuda', 'Configuración']);
    expect(sidebar.getByRole('link', { name: 'Inicio' }).getAttribute('aria-current')).toBe('page');
    expect(sidebar.queryByText('Gestiones')).toBeNull();
  });
  it('hides Administración from sellers and names the seller by sex in the footer', () => {
    auth.role = 'user'; auth.name = 'Morena';
    renderAt('/');
    expect(within(screen.getByRole('navigation', { name: 'Navegación principal' })).queryByText('Administración')).toBeNull();
    expect(screen.getByRole('button', { name: 'Morena · Vendedora' })).toBeTruthy();
  });
  it('keeps the profile, script, theme and logout in the footer menu', async () => {
    renderAt('/');
    fireEvent.click(screen.getByRole('button', { name: 'Admin Test · Admin' }));
    expect(await screen.findByRole('menuitem', { name: 'Script de WhatsApp' })).toBeTruthy();
    expect(screen.getByText('Cerrar sesión')).toBeTruthy();
  });
  it('keeps a page crumb that is set on the first render', () => {
    renderAt('/accounts/1');
    const trail = screen.getByRole('navigation', { name: 'Ruta' });
    expect(trail.textContent).toContain('Mis negocios');
    expect(trail.querySelector('[aria-current="page"]')?.textContent).toBe('Casa del Río');
  });
  it('keeps Ctrl+K and the online users indicator in the header', () => {
    renderAt('/');
    expect(screen.getAllByRole('button', { name: 'Abrir accesos rápidos' }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('1 en línea').length).toBeGreaterThan(0);
  });
  it('shows the phone bar with badges and highlights «Más» on its page', () => {
    renderAt('/more');
    const bar = within(screen.getByRole('navigation', { name: 'Navegación inferior' }));
    expect(bar.getAllByRole('link').map(link => link.getAttribute('aria-label'))).toEqual(['Inicio', 'Negocios', 'Tareas (3)', 'Bandeja (2)', 'Más']);
    expect(bar.getByRole('link', { name: 'Más' }).getAttribute('aria-current')).toBe('page');
    expect(bar.getByRole('link', { name: 'Inicio' }).getAttribute('aria-current')).toBeNull();
  });
});
