import {afterEach,beforeAll,describe,expect,it} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {MemoryRouter} from 'react-router-dom';
import EarningsGuidePage from './earnings-guide';
import {QUANTITY_BONUS_RULE} from '../helpers/earningsPolicy';

beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);});
afterEach(cleanup);
const mount=()=>render(<MantineProvider><MemoryRouter initialEntries={['/earnings/guide']}><EarningsGuidePage/></MemoryRouter></MantineProvider>);

describe('Ganancias · Cómo funciona (spec 111 D19)',()=>{
 it('shows the two tabs, with «Cómo funciona» active and no «Mis ganancias»',()=>{
  mount();
  const nav=screen.getByRole('navigation',{name:'Ganancias'});
  expect(screen.getByRole('link',{name:'Simulador'}).getAttribute('href')).toBe('/earnings/simulator');
  expect(screen.getByRole('link',{name:'Cómo funciona'}).getAttribute('aria-current')).toBe('page');
  expect(nav.textContent).not.toContain('Mis ganancias');
 });
 it('explains that each sale counts once, in the month it was closed',()=>{
  mount();
  expect(QUANTITY_BONUS_RULE).toBe('Cada venta cuenta una vez, en el mes en que la cerraste, sin importar cuántos meses pague o adelante el cliente después.');
  expect(screen.getByText(QUANTITY_BONUS_RULE)).toBeTruthy();
 });
});
