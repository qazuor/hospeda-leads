import {useState} from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {ContactTemplateList,TEMPLATE_SEARCH_MIN,type ContactTemplateOption} from './ContactTemplateList';

const option=(n:number,over:Partial<ContactTemplateOption>={}):ContactTemplateOption=>({id:String(n),name:`Modelo ${n}`,vertical:null,commercialProfile:null,subject:null,text:`Texto ${n}`,searchText:`Modelo ${n} Texto ${n}`,...over});
const many=(count:number)=>Array.from({length:count},(_,i)=>option(i+1));
type Props=Parameters<typeof ContactTemplateList>[0];
const Harness=(props:Omit<Props,'search'|'onSearch'>)=>{const [search,setSearch]=useState('');return <ContactTemplateList {...props} search={search} onSearch={setSearch}/>;};
const show=(props:Partial<Props>={})=>{const onPick=vi.fn();render(<MantineProvider><Harness options={many(3)} suggestedId="1" scopeLine="alcance" disabledReason="" busy={false} onPick={onPick} {...props}/></MantineProvider>);return onPick;};
const names=()=>screen.getAllByRole('button').map(b=>b.querySelector('strong')?.textContent);

describe('ContactTemplateList',()=>{
 beforeEach(()=>{window.matchMedia=vi.fn().mockImplementation(()=>({matches:false,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
 afterEach(cleanup);
 it('shows the suggested template first and says there are more',()=>{
  const onPick=show();
  const first=screen.getAllByRole('button')[0];
  expect(first.textContent).toMatch(/Sugerido para este negocio.*Modelo 1.*Usar este mensaje/);
  expect(screen.getByRole('heading',{name:'Otros mensajes (2)'})).toBeTruthy();
  fireEvent.click(first);
  expect(onPick).toHaveBeenCalledWith('1');
 });
 it('shows a plain list without a suggestion',()=>{
  show({suggestedId:null});
  expect(screen.queryByText('Sugerido para este negocio')).toBeNull();
  expect(screen.queryByRole('heading',{name:/Otros mensajes/})).toBeNull();
  expect(names()).toEqual(['Modelo 1','Modelo 2','Modelo 3']);
 });
 it('offers the search only for long lists and searches every template, the suggested one included',()=>{
  show({options:many(TEMPLATE_SEARCH_MIN-1)});
  expect(screen.queryByLabelText('Buscar mensaje modelo')).toBeNull();
  cleanup();
  show({options:many(TEMPLATE_SEARCH_MIN)});
  fireEvent.change(screen.getByLabelText('Buscar mensaje modelo'),{target:{value:'texto 1'}});
  expect(names()).toEqual(['Modelo 1']);
  fireEvent.change(screen.getByLabelText('Buscar mensaje modelo'),{target:{value:'nada'}});
  expect(screen.getByText('No hay mensajes modelo que coincidan con la búsqueda.')).toBeTruthy();
 });
 it('keeps every template off with a reason, and explains an empty list',()=>{
  const onPick=show({disabledReason:'Elegí un destinatario válido antes de continuar.'});
  expect(screen.getAllByRole('button').every(b=>(b as HTMLButtonElement).disabled)).toBe(true);
  fireEvent.click(screen.getAllByRole('button')[0]);
  expect(onPick).not.toHaveBeenCalled();
  cleanup();
  show({options:[],suggestedId:null});
  expect(screen.getByText(/Podés escribir uno desde cero/)).toBeTruthy();
 });
});
