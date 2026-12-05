import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import {FEES_CHECKED_ON,QUANTITY_BONUS_RULE} from '../helpers/earningsPolicy';
import {fallbackEarningsCatalog,type EarningsCatalog} from '../helpers/earningsCatalog';
import {formatArs} from '../helpers/earningsSimulator';
import {earningsCatalogFromHospeda} from '../helpers/earningsCatalog';
import {hospedaCatalogSchema} from '../helpers/hospedaContract';
import {productionCatalog} from '../../scripts/lib/hospedaFixtures';

const api=vi.hoisted(()=>({catalog:vi.fn()}));
vi.mock('../endpoints/earnings_catalog.schema',async original=>({...await original<typeof import('../endpoints/earnings_catalog.schema')>(),getEarningsCatalog:api.catalog}));
import EarningsGuidePage from './earnings-guide';

beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);});
beforeEach(()=>{api.catalog.mockReset();api.catalog.mockResolvedValue(fallbackEarningsCatalog());});
afterEach(cleanup);
const mount=()=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter initialEntries={['/earnings/guide']}><EarningsGuidePage/></MemoryRouter></QueryClientProvider></MantineProvider>);
/** A Hospeda catalog read now: Alojamiento with a new plan, no Premium in Experiencias. */
const hospeda=():EarningsCatalog=>({source:'hospeda',fetchedAt:new Date(),addons:[{slug:'destacado',name:'Destacado',price:10000,recurring:true,cycle:'monthly',verticals:['lodging']},{slug:'anual',name:'Anual',price:90000,recurring:true,cycle:'annual',verticals:['lodging']}],verticals:[
 {vertical:'lodging',hospedaVertical:'accommodation',label:'Alojamiento',trialDays:30,plans:[{slug:'basic',name:'Básico',rank:1,monthlyPrice:20000},{slug:'professional',name:'Profesional',rank:2,monthlyPrice:40000},{slug:'plus',name:'Plus',rank:5,monthlyPrice:90000}]},
 {vertical:'experiences',hospedaVertical:'experience',label:'Experiencias',trialDays:30,plans:[{slug:'basic',name:'Básico',rank:1,monthlyPrice:15000}]},
]});

describe('Ganancias · Cómo funciona (spec 111 D19)',()=>{
 it('shows the three tabs, with «Cómo funciona» active and «Mis ganancias» third (spec 113)',async()=>{
  mount();
  await screen.findByRole('heading',{name:'Planes y tarifas mensuales'});
  const nav=screen.getByRole('navigation',{name:'Ganancias'});
  expect(screen.getByRole('link',{name:'Simulador'}).getAttribute('href')).toBe('/earnings/simulator');
  expect(screen.getByRole('link',{name:'Cómo funciona'}).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link',{name:'Mis ganancias'}).getAttribute('href')).toBe('/earnings/mine');
  expect([...nav.querySelectorAll('a')].map(a=>a.textContent)).toEqual(['Simulador','Cómo funciona','Mis ganancias']);
 });
 it('explains that each sale counts once, in the month it was closed',async()=>{
  mount();
  expect(QUANTITY_BONUS_RULE).toBe('Cada venta cuenta una vez, en el mes en que la cerraste, sin importar cuántos meses pague o adelante el cliente después.');
  expect(await screen.findByText(QUANTITY_BONUS_RULE)).toBeTruthy();
 });
});

describe('Ganancias · Cómo funciona with the Hospeda catalog (spec 113 P7)',()=>{
 it('shows the reference prices notice for the fallback catalog',async()=>{
  mount();
  expect(await screen.findByText(`Precios de referencia del ${FEES_CHECKED_ON}.`)).toBeTruthy();
  expect(screen.getByRole('cell',{name:formatArs({amount:18000})})).toBeTruthy();
 });
 it('builds the plans table and the examples from the catalog (new plan, missing plan as a dash)',async()=>{
  api.catalog.mockResolvedValue(hospeda());
  mount();
  await screen.findByRole('columnheader',{name:'Plus'});
  expect(within(screen.getAllByRole('table')[0]!).getAllByRole('columnheader').map(h=>h.textContent)).toEqual(['Vertical','Básico','Profesional','Plus']);
  expect(screen.getByRole('row',{name:/Experiencias/}).textContent).toContain('—');
  expect(screen.getByText(/Ejemplo: un Básico de Alojamiento paga \$\s20\.000 por mes/)).toBeTruthy();
  expect(screen.getByText(/Destacado \$\s10\.000 por mes/)).toBeTruthy();
  expect(screen.getByText(/Anual \$\s90\.000 por año/)).toBeTruthy();
  expect(screen.getByText('Precios vigentes de Hospeda.')).toBeTruthy();
 });
 it('falls back to the reference prices when the catalog request fails',async()=>{
  api.catalog.mockRejectedValue(new Error('caído'));
  mount();
  expect(await screen.findByText(`No pudimos cargar los precios de Hospeda. Precios de referencia del ${FEES_CHECKED_ON}.`)).toBeTruthy();
  expect(screen.getByRole('cell',{name:formatArs({amount:18000})})).toBeTruthy();
 });
 it('lines up the production catalog by rank position with display names (hospeda2 0144 shape)',async()=>{
  const value=productionCatalog();value.verticals[0]!.trialDays=21;
  api.catalog.mockResolvedValue(earningsCatalogFromHospeda({catalog:hospedaCatalogSchema.parse(value),fetchedAt:new Date()}));
  mount();
  await screen.findByRole('row',{name:/Comer y salir/});
  expect(within(screen.getAllByRole('table')[0]!).getAllByRole('columnheader').map(h=>h.textContent)).toEqual(['Vertical','Básico','Profesional','Premium']);
  expect(screen.getByRole('row',{name:/Comer y salir/}).textContent).not.toMatch(/Comer y salir Comer y salir|—/);
  expect(screen.getByRole('row',{name:/Alojamiento/}).textContent).toContain('Basic ·');
  expect(screen.getByText(/Cada negocio tiene 21 días gratis/)).toBeTruthy();
 });
});
