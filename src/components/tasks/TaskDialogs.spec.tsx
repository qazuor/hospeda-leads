import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';

const mocks=vi.hoisted(()=>({postWork:vi.fn(),success:vi.fn()}));
vi.mock('../../endpoints/work.schema',async original=>({...await original<typeof import('../../endpoints/work.schema')>(),postWork:mocks.postWork}));
vi.mock('../../helpers/crmFeedback',async original=>({...await original<typeof import('../../helpers/crmFeedback')>(),crmSuccess:mocks.success}));
import {NewTaskDialog} from './NewTaskDialog';
import {PostponeTaskDialog} from '../business/BusinessRecordDialogs';
import {localDay} from '../../helpers/workDates';
import {addDays} from '../../helpers/taskView';

beforeAll(()=>{window.matchMedia=window.matchMedia||((query:string)=>({matches:false,media:query,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent:()=>false,onchange:null}) as MediaQueryList);globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};});
beforeEach(()=>{mocks.postWork.mockReset();mocks.success.mockReset();});
afterEach(cleanup);
const wrap=(node:React.ReactNode)=>render(<MantineProvider><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider></MantineProvider>);
const users=[{email:'admin@example.com',displayName:'Admin',role:'admin' as const},{email:'morena@example.com',displayName:'Morena',role:'user' as const},{email:'lucia@example.com',displayName:'Lucía',role:'user' as const}];

describe('NewTaskDialog (spec 111 §Nueva tarea)',()=>{
 it('creates a general task for today and retries with the same requestKey after an error, keeping the title',async()=>{
  // Arrange
  const onClose=vi.fn();mocks.postWork.mockRejectedValueOnce(new Error('Sin conexión')).mockResolvedValueOnce({ok:true,ids:['1']});
  wrap(<NewTaskDialog admin={false} selfEmail="seller@example.com" users={[]} onClose={onClose}/>);
  const dialog=await screen.findByRole('dialog');
  const create=within(dialog).getByRole('button',{name:'Crear tarea'}) as HTMLButtonElement;
  expect(create.disabled).toBe(true);
  // Act
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Revisar listado'}});
  fireEvent.click(within(dialog).getByLabelText('Tarea general (sin negocio)'));
  fireEvent.click(create);
  // Assert
  expect(await within(dialog).findByRole('alert')).toBeTruthy();
  expect((within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita') as HTMLInputElement).value).toBe('Revisar listado');
  fireEvent.click(within(dialog).getByRole('button',{name:'Reintentar'}));
  await waitFor(()=>expect(onClose).toHaveBeenCalled());
  const [first,second]=mocks.postWork.mock.calls.map(call=>call[0]);
  expect(first).toMatchObject({action:'task_save',title:'Revisar listado',dueDate:localDay(),general:true});
  expect(first).not.toHaveProperty('assignees');
  expect(second.requestKey).toBe(first.requestKey);
 });
 it('lets an admin assign several people or every seller',async()=>{
  mocks.postWork.mockResolvedValue({ok:true,ids:['1','2']});
  wrap(<NewTaskDialog admin selfEmail="admin@example.com" users={users} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  expect(within(dialog).getByText(/Se crea una tarea separada para cada vendedor elegido/)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button',{name:'Morena'}));
  expect(within(dialog).getByRole('button',{name:'Admin (vos)'}).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(within(dialog).getByLabelText('Todos los vendedores (2)'));
  expect(within(dialog).queryByRole('group',{name:'Personas'})).toBeNull();
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Cargar fotos'}});
  fireEvent.click(within(dialog).getByLabelText('Tarea general (sin negocio)'));
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith(expect.objectContaining({assignees:'all_sellers',general:true})));
  await waitFor(()=>expect(mocks.success).toHaveBeenCalledWith('Se crearon 2 tareas',undefined,expect.stringContaining('Cargar fotos')));
 });
});

describe('PostponeTaskDialog (spec 111 §Posponer)',()=>{
 const today=localDay();
 const task={id:'9',title:'Llamar a Los Aromos',dueDate:today,updatedAt:new Date('2026-12-01T12:00:00Z'),accountName:'Los Aromos',accountCode:'H1042'};
 it('needs a reason, sends the date and keeps the text on error',async()=>{
  mocks.postWork.mockRejectedValue(new Error('La tarea cambió, recargá'));
  wrap(<PostponeTaskDialog task={task} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  const submit=within(dialog).getByRole('button',{name:'Posponer'}) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);expect(within(dialog).getByText('Elegí o escribí una razón')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button',{name:'No atendió'}));
  fireEvent.change(within(dialog).getByLabelText('Motivo'),{target:{value:'Atiende a la tarde'}});
  fireEvent.click(within(dialog).getByRole('button',{name:/^Mañana/}));
  fireEvent.click(submit);
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith({action:'task_postpone',taskId:'9',expectedUpdatedAt:'2026-12-01T12:00:00.000Z',reasonCode:'no_answer',reasonText:'Atiende a la tarde',date:addDays({day:today,n:1})}));
  expect((await within(dialog).findByRole('alert')).textContent).toBe('La tarea cambió, recargá');
  expect((within(dialog).getByLabelText('Motivo') as HTMLInputElement).value).toBe('Atiende a la tarde');
  expect(within(dialog).getByRole('button',{name:'Reintentar'})).toBeTruthy();
 });
});
