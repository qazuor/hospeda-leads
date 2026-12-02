import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
import type {Notice} from '../helpers/notices';

vi.mock('../endpoints/notices.schema',()=>({saveNotices:vi.fn()}));
import {NoticeList} from './NoticeList';

beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
afterEach(cleanup);
const notice=(n:number):Notice=>({id:String(n),kind:'task_assigned',accountId:null,title:`Aviso ${n}`,body:'',link:null,createdAt:new Date('2026-12-02T12:00:00Z'),readAt:null});

describe('NoticeList',()=>{
 it('shows the first three and «Ver todos» for the rest',()=>{
  render(<MantineProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter><NoticeList notices={[1,2,3,4,5].map(notice)}/></MemoryRouter></QueryClientProvider></MantineProvider>);
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  fireEvent.click(screen.getByRole('button',{name:'Ver todos (5)'}));
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.getByRole('button',{name:'Ver menos'})).toBeTruthy();
 });
});
