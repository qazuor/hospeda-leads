import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';

const tooltipRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('../components/Tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => { tooltipRenders.count++; return <>{children}</>; },
  TooltipTrigger: ({ children }: { children: React.ReactNode; asChild?: boolean }) => <>{children}</>,
  TooltipContent: () => null,
  DisabledTooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
import { MemoryRouter } from 'react-router-dom';
import { BusinessTableRow, dateCell, isFoldingWidth, phoneColumnValue } from './business-list';
import { businessCardSummary } from '../components/BusinessCard';

beforeAll(() => {
  window.matchMedia = vi.fn().mockImplementation(query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});
afterEach(cleanup);

type RowProps = React.ComponentProps<typeof BusinessTableRow>;
const row = { id: '-7', accountId: '7', nombre: 'Hotel Río', telefono: '343 555', email: 'rio@example.test', canModify: true, code: 'H7', doNotContact: false } as unknown as RowProps['row'];
const columns = ['telefono', 'email'];
const pins = {};
const groups:RowProps['groups']=[];
const onToggle = vi.fn(), onOpen = vi.fn();
function Harness({ selected }: { tick: number; selected: boolean }) {
  return <MantineProvider><table><tbody><BusinessTableRow row={row} columns={columns} groups={groups} pins={pins} selected={selected} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen} /></tbody></table></MantineProvider>;
}

describe('BusinessTableRow', () => {
  it('skips re-rendering when the list re-renders with the same row props', () => {
    tooltipRenders.count = 0;
    const view = render(<Harness tick={1} selected={false} />);
    const initial = tooltipRenders.count;
    expect(initial).toBe(columns.length);
    view.rerender(<Harness tick={2} selected={false} />);
    expect(tooltipRenders.count).toBe(initial);
    view.rerender(<Harness tick={3} selected />);
    expect(tooltipRenders.count).toBe(initial * 2);
    expect((screen.getByRole('checkbox', { name: 'Seleccionar Hotel Río' }) as HTMLInputElement).checked).toBe(true);
  });
  it('renders classification badges read-only: inline editing left the advanced list with managements',()=>{
    const groupedRow={...row,tipo:'Hospedaje',subtipo:'Cabañas',accountTipos:['Hospedaje'],accountSubtipos:['Cabañas'],canModify:true};
    const group={id:'classification',name:'Tipo',members:['tipo','subtipo']};
    render(<MantineProvider><table><tbody><BusinessTableRow row={groupedRow} columns={['group:classification']} groups={[group]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Vertical')).toBeTruthy();expect(screen.getByText('Subtipo')).toBeTruthy();expect(screen.getAllByText('Cabañas').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button',{name:/Editar/})).toBeNull();
  });
  it('renders both business verticals and subtypes and shows +N in the compact list slot',()=>{
    const multi={...row,tipo:'Hotel',subtipo:'Hotel boutique',accountTipos:['Hotel','Gastronomía'],accountSubtipos:['Hotel boutique','Restaurante'],canModify:false};
    render(<MantineProvider><table><tbody><BusinessTableRow row={multi} columns={['tipo','subtipo']} groups={[]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Hotel')).toBeTruthy();expect(screen.getAllByText('Hotel boutique')).toHaveLength(2);expect(screen.getByText('+1')).toBeTruthy();expect(screen.getByText('Restaurante')).toBeTruthy();
  });
  it('renders an empty classification member as a dash',()=>{
    const group={id:'classification',name:'Tipo',members:['tipo','ciudad']};
    render(<MantineProvider><table><tbody><BusinessTableRow row={{...row,tipo:'Hospedaje',ciudad:null,accountTipos:['Hospedaje'],accountSubtipos:[]}} columns={['group:classification']} groups={[group]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Ciudad')).toBeTruthy();expect(screen.getByText('—')).toBeTruthy();
  });
  it('keeps an empty group member visible as a dash when it is not editable',()=>{
    const group={id:'contact',name:'Contacto',members:['contactName','telefono']};
    render(<MantineProvider><table><tbody><BusinessTableRow row={{...row,contactName:'Ana',telefono:null,canModify:false}} columns={['group:contact']} groups={[group]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Persona de contacto')).toBeTruthy();expect(screen.getByText('Teléfono')).toBeTruthy();expect(screen.getByText('Ana')).toBeTruthy();expect(screen.getByText('—')).toBeTruthy();
  });
  it('limits table lines, opens every member in a permission-aware popover and returns focus on Escape',async()=>{
    const group={id:'classification',name:'Tipo',members:['tipo','subtipo','ciudad'],maxVisible:2};
    render(<MantineProvider><table><tbody><BusinessTableRow row={{...row,tipo:'Hospedaje',subtipo:'Cabañas',ciudad:'Colón',canModify:false}} columns={['group:classification']} groups={[group]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Vertical')).toBeTruthy();expect(screen.getByText('Subtipo')).toBeTruthy();expect(screen.queryByText('Ciudad')).toBeNull();
    const trigger=screen.getByRole('button',{name:'Ver los 1 datos más de Tipo'});expect(trigger.textContent).toBe('+1 más');trigger.focus();fireEvent.click(trigger);
    const content=await screen.findByLabelText('Datos de Tipo');expect(content.querySelector('[data-group-popover]')?.textContent).toContain('Ciudad');await waitFor(()=>expect(content.querySelector('[data-group-popover]')?.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(content,{key:'Escape'});await waitFor(()=>expect(screen.queryByLabelText('Datos de Tipo')).toBeNull());expect(document.activeElement).toBe(trigger);
  });
  it('shows all table members without a more button for Todos or a full line limit',()=>{
    const group={id:'classification',name:'Tipo',members:['tipo','subtipo','ciudad']};
    const view=render(<MantineProvider><table><tbody><BusinessTableRow row={{...row,tipo:'Hospedaje',accountTipos:['Hospedaje'],ciudad:'Colón'}} columns={['group:classification']} groups={[group]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.getByText('Ciudad')).toBeTruthy();expect(screen.queryByRole('button',{name:/Ver los/})).toBeNull();
    view.rerender(<MantineProvider><table><tbody><BusinessTableRow row={{...row,tipo:'Hospedaje',accountTipos:['Hospedaje'],ciudad:'Colón'}} columns={['group:classification']} groups={[{...group,maxVisible:3}]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider>);
    expect(screen.queryByRole('button',{name:/Ver los/})).toBeNull();
  });
  it('renders the actions column as contact icons for the available channels plus Nota',()=>{
    render(<MemoryRouter><MantineProvider><table><tbody><BusinessTableRow row={{...row,whatsapp:'343 111',perfilInstagram:null,email:null}} columns={['nombre','actions']} groups={[]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider></MemoryRouter>);
    expect(screen.getByRole('link',{name:'WhatsApp'}).getAttribute('href')).toBe('/accounts/7?contact=whatsapp');
    expect(screen.getByRole('link',{name:'Llamar'}).getAttribute('href')).toBe('/accounts/7?contact=call');
    expect(screen.queryByRole('link',{name:'Instagram'})).toBeNull();expect(screen.queryByRole('link',{name:'Email'})).toBeNull();
    expect(screen.getByRole('button',{name:/Nota/})).toBeTruthy();expect(screen.getByText(/H7/)).toBeTruthy();
  });
  it('disables every channel of a «No contactar» business',()=>{
    render(<MemoryRouter><MantineProvider><table><tbody><BusinessTableRow row={{...row,doNotContact:true}} columns={['actions']} groups={[]} pins={{}} selected={false} admin={false} users={undefined} onToggle={onToggle} onOpen={onOpen}/></tbody></table></MantineProvider></MemoryRouter>);
    expect(screen.queryByRole('link',{name:'Llamar'})).toBeNull();const call=screen.getByRole('button',{name:'Llamar'}) as HTMLButtonElement;expect(call.disabled||call.getAttribute('aria-disabled')==='true').toBe(true);
  });
  it('defines compact labels and single-line ellipsis for group values and editors',()=>{
    const css=readFileSync(resolve(__dirname,'../components/BusinessColumnGroupCell.module.css'),'utf8');
    expect(css).toMatch(/\.label\{[^}]*font-size:10px/);expect(css).toMatch(/\.label\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/);
    expect(css).toMatch(/\.member>div\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/);expect(css).toMatch(/\.more:focus-visible\{/);expect(css).toMatch(/\.popover\{[^}]*max-width:min\(340px,calc\(100vw - 24px\)\)/);
  });
});

describe('business list date and card helpers', () => {
  const utcMidnight = new Date('2026-11-01T00:00:00Z');
  it('shows DATE columns as the calendar day, not the Argentina instant', () => {
    expect(dateCell('fechaProximaAccion', utcMidnight)).toMatch(/^1 (de )?nov/i);
    expect(dateCell('createdAt', utcMidnight)).toMatch(/^31 (de )?oct/i);
  });
  it('summarizes a card with the business code and city', () => {
    expect(businessCardSummary({ code: 'H12', ciudad: 'Colón' })).toBe('H12 · Colón');
    expect(businessCardSummary({ code: 'H12', ciudad: null })).toBe('H12');
    // Smoke 2: the city is not repeated when the «Ciudad» field already shows on the card.
    expect(businessCardSummary({ code: 'H12', ciudad: 'Colón' }, { cityField: true })).toBe('H12');
  });
});

describe('smoke 3 list fixes', () => {
  it('shows the WhatsApp number in «Teléfono» when the business has no generic phone (m12)', () => {
    expect(phoneColumnValue({ telefono: null, whatsapp: '+5493447000000' })).toEqual({ kind: 'whatsapp', value: '+5493447000000' });
    expect(phoneColumnValue({ telefono: '03447 421180', whatsapp: '+5493447000000' })).toEqual({ kind: 'phone', value: '03447 421180' });
    expect(phoneColumnValue({ telefono: null, whatsapp: null })).toEqual({ kind: 'phone', value: null });
  });
  it('folds the views and filters only between 768 and 1279 px (m10)', () => {
    expect([767, 768, 1024, 1279, 1280].map(isFoldingWidth)).toEqual([false, true, true, true, false]);
  });
  it('shows creation and last contact on their Argentina day, the next step on its calendar day (M1)', () => {
    expect(dateCell('fechaCreacion', new Date('2026-12-03T02:10:00Z'))).toMatch(/^2 de dic/);
    expect(dateCell('fechaUltimoContacto', new Date('2026-12-03T02:10:00Z'))).toMatch(/^2 de dic/);
    expect(dateCell('fechaProximaAccion', new Date('2026-12-03T00:00:00Z'))).toMatch(/^3 de dic/);
  });
});

