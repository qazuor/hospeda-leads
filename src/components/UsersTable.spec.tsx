import {afterEach,beforeAll,describe,expect,it} from 'vitest';
import {cleanup,render,screen,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import type {OperationalUser} from '../endpoints/settings_GET.schema';
import {UsersTable} from './UsersTable';

afterEach(cleanup);
beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);});
const base={id:1,email:'real@example.com',fullName:'Ana Real',displayName:'Ana Visible',phone:'+54 9 11 1111-1111',whatsappPhones:['5493442000001','5493442000002'],salesVerticals:['Alojamiento','Gastronomía'],deactivatedAt:null,sex:null,senderEmail:'ana@hospeda.com.ar',role:'user',hasPassword:true,invitationPending:false} as OperationalUser;
const show=(user:Partial<OperationalUser>={})=>{
  render(<MantineProvider><UsersTable rows={[{...base,...user}]} renderActions={row=><button>Editar {row.id}</button>}/></MantineProvider>);
  return Array.from(screen.getByTestId('user-row-1').children) as HTMLElement[];
};

describe('UsersTable',()=>{
  it('groups each user in the six requested columns',()=>{
    const [user,real,hospeda,role,status,actions]=show();
    for(const name of ['Usuario','Contacto real','Contacto Hospeda','Rol','Estado','Acciones'])expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    expect(user.querySelector('strong')?.textContent).toBe('Ana Real');
    expect(within(user).getByText('Ana Visible')).toBeTruthy();
    expect(within(real).getByText('real@example.com')).toBeTruthy();
    expect(within(real).getByText('+54 9 11 1111-1111')).toBeTruthy();
    expect(within(hospeda).getByText('ana@hospeda.com.ar')).toBeTruthy();
    expect(within(hospeda).getByText('5493442000001')).toBeTruthy();
    expect(within(hospeda).getByText('5493442000002')).toBeTruthy();
    expect(within(role).getByText('Alojamiento, Gastronomía')).toBeTruthy();
    expect(within(status).getByText('Activo')).toBeTruthy();
    expect(within(actions).getByText('Editar 1')).toBeTruthy();
  });
  it('says what is missing instead of leaving blanks',()=>{
    const [user,real,hospeda,role]=show({fullName:null,phone:null,senderEmail:null,whatsappPhones:[],salesVerticals:[]});
    expect(user.querySelector('strong')?.textContent).toBe('Ana Visible');
    expect(within(user).getByText('Nombre real sin cargar')).toBeTruthy();
    expect(within(real).getAllByText('Sin cargar')).toHaveLength(1);
    expect(within(hospeda).getAllByText('Sin cargar')).toHaveLength(2);
    expect(within(role).getByText('Todas las verticales')).toBeTruthy();
  });
  it('shows an admin with every vertical, since the limit does not apply to them',()=>{
    const role=show({role:'admin'})[3];
    expect(within(role).getByText('Administrador')).toBeTruthy();
    expect(within(role).getByText('Todas las verticales')).toBeTruthy();
  });
});
