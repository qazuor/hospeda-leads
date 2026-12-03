import React from 'react';
import {afterEach,beforeAll,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {MemoryRouter} from 'react-router-dom';

const auth=vi.hoisted(()=>({state:{type:'unauthenticated'} as Record<string,unknown>}));
vi.mock('../helpers/useAuth',()=>({useAuth:()=>({authState:auth.state})}));
import PasswordRecoveryPage from './password-recovery';

beforeAll(()=>{window.matchMedia=vi.fn().mockImplementation(query=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}}));});
afterEach(cleanup);
const show=()=>render(<MantineProvider><MemoryRouter><PasswordRecoveryPage/></MemoryRouter></MantineProvider>);

describe('Cambiar contraseña for a signed-in user (spec 111 smoke N12)',()=>{
 it('fills her email and goes back to Configuración, not to the login',()=>{
  auth.state={type:'authenticated',user:{id:1,email:'ana@example.com',displayName:'Ana',role:'user'}};
  show();
  expect(screen.getByRole('heading',{name:'Cambiar contraseña'})).toBeTruthy();
  expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ana@example.com');
  expect(screen.getByRole('link',{name:'Volver a Configuración'}).getAttribute('href')).toBe('/settings');
  expect(screen.queryByText('Volver al login')).toBeNull();
 });
 it('keeps the public recovery for a signed-out visitor',()=>{
  auth.state={type:'unauthenticated'};
  show();
  expect(screen.getByRole('link',{name:'Volver al login'})).toBeTruthy();
 });
});
