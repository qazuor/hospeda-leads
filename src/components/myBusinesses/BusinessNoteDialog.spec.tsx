import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';

const mocks=vi.hoisted(()=>({save:vi.fn(),success:vi.fn()}));
vi.mock('../../endpoints/business_notes_POST.schema',async original=>({...await original<typeof import('../../endpoints/business_notes_POST.schema')>(),saveBusinessNote:mocks.save}));
vi.mock('../../helpers/crmFeedback',async original=>({...await original<typeof import('../../helpers/crmFeedback')>(),crmSuccess:mocks.success}));
import {BusinessNoteDialog} from './BusinessNoteDialog';

beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation((media:string)=>({matches:false,media,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
afterEach(()=>{cleanup();vi.clearAllMocks();});
const show=(path:string)=>render(<MantineProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}><BusinessNoteDialog target={{id:'7',code:'H7',name:'Hotel Sol'}} onClose={()=>{}}/></MemoryRouter></QueryClientProvider></MantineProvider>);
const save=async()=>{fireEvent.change(screen.getByRole('textbox'),{target:{value:'Llamar a la tarde'}});fireEvent.click(screen.getByRole('button',{name:/Guardar/}));await waitFor(()=>expect(mocks.success).toHaveBeenCalledTimes(1));};

describe('BusinessNoteDialog saved toast (smoke 3 C1)',()=>{
 it('offers «Abrir ficha» from a list',async()=>{
  mocks.save.mockResolvedValue({id:'1',createdAt:new Date()});
  show('/accounts');
  await save();
  expect(mocks.success).toHaveBeenCalledWith('Nota guardada',{label:'Abrir ficha',href:'/accounts/7'});
 });
 it('drops «Abrir ficha» when the note was written on that record',async()=>{
  mocks.save.mockResolvedValue({id:'1',createdAt:new Date()});
  show('/accounts/7');
  await save();
  expect(mocks.success).toHaveBeenCalledWith('Nota guardada',undefined);
 });
});
