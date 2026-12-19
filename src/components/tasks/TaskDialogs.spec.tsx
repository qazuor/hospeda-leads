import {afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {MantineProvider} from '@mantine/core';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';

const mocks=vi.hoisted(()=>({postWork:vi.fn(),success:vi.fn(),detail:vi.fn()}));
vi.mock('../../endpoints/work.schema',async original=>({...await original<typeof import('../../endpoints/work.schema')>(),postWork:mocks.postWork}));
vi.mock('../../endpoints/commercial.schema',async original=>({...await original<typeof import('../../endpoints/commercial.schema')>(),getCommercialDetail:mocks.detail}));
vi.mock('../../helpers/crmFeedback',async original=>({...await original<typeof import('../../helpers/crmFeedback')>(),crmSuccess:mocks.success}));
import {NewTaskDialog} from './NewTaskDialog';
import {otherAssigneeLabel} from './TaskList';
import {BusinessTaskDialog,PostponeTaskDialog} from '../business/BusinessRecordDialogs';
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
 it('sends the note as a business note for a business task and as the description for a general one, and nothing when empty',async()=>{
  // Arrange
  mocks.postWork.mockResolvedValue({ok:true,ids:['1']});
  wrap(<NewTaskDialog admin={false} selfEmail="seller@example.com" users={[]} initialBusiness={{id:'42',code:'H42',name:'Hotel Sol'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Mandar precios'}});
  // Act: empty note
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledTimes(1));
  expect(mocks.postWork.mock.calls[0]![0]).not.toHaveProperty('note');
  expect(mocks.postWork.mock.calls[0]![0]).not.toHaveProperty('description');
  expect(mocks.success).toHaveBeenLastCalledWith('Tarea creada',undefined,expect.any(String));
  // Act: business note
  fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'),{target:{value:'  Pidió precios de 2025  '}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledTimes(2));
  expect(mocks.postWork.mock.calls[1]![0]).toMatchObject({accountId:'42',note:'Pidió precios de 2025'});
  expect(mocks.postWork.mock.calls[1]![0]).not.toHaveProperty('description');
  await waitFor(()=>expect(mocks.success).toHaveBeenLastCalledWith('Tarea creada con nota',undefined,expect.any(String)));
 });
 it('uses the note as the description of a general task',async()=>{
  mocks.postWork.mockResolvedValue({ok:true,ids:['1']});
  wrap(<NewTaskDialog admin={false} selfEmail="seller@example.com" users={[]} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Revisar listado'}});
  fireEvent.click(within(dialog).getByLabelText('Tarea general (sin negocio)'));
  fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'),{target:{value:'Mirar los pendientes'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith(expect.objectContaining({general:true,description:'Mirar los pendientes'})));
  expect(mocks.postWork.mock.calls[0]![0]).not.toHaveProperty('note');
 });
 it('BusinessTaskDialog sends the note with the task',async()=>{
  mocks.postWork.mockResolvedValue({ok:true,ids:['1']});
  wrap(<BusinessTaskDialog business={{id:'7',code:'H7',name:'Posada'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Mandarle la propuesta'),{target:{value:'Mandar propuesta'}});
  fireEvent.change(within(dialog).getByLabelText('Nota (opcional)'),{target:{value:'Hablé con el dueño'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith(expect.objectContaining({accountId:'7',note:'Hablé con el dueño'})));
  await waitFor(()=>expect(mocks.success).toHaveBeenCalledWith('Tarea creada con nota',undefined,expect.any(String)));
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
 it('limits a business task to its responsible, preselects her and says why «Todos los vendedores» is gone (owner decision N14)',async()=>{
  // Arrange
  mocks.postWork.mockResolvedValue({ok:true,ids:['1']});
  mocks.detail.mockResolvedValue({account:{id:'42',assignedUserEmail:'morena@example.com',referredToLeandro:false,referredOriginalOwnerEmail:null}});
  wrap(<NewTaskDialog admin selfEmail="admin@example.com" users={users} initialBusiness={{id:'42',code:'H42',name:'Hotel Sol'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  // Assert: only the responsible and the admin, the responsible preselected, no «Todos los vendedores».
  expect(await within(dialog).findByText(/Una tarea de un negocio es para su responsable \(Morena\) o para vos/)).toBeTruthy();
  expect(within(dialog).queryByLabelText(/Todos los vendedores/)).toBeNull();
  expect(within(dialog).queryByRole('button',{name:'Lucía'})).toBeNull();
  expect(within(dialog).getByRole('button',{name:'Morena'}).getAttribute('aria-pressed')).toBe('true');
  expect(within(dialog).getByRole('button',{name:'Admin (vos)'}).getAttribute('aria-pressed')).toBe('false');
  // Act
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Mandar precios'}});
  fireEvent.click(within(dialog).getByRole('button',{name:'Crear tarea'}));
  // Assert
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith(expect.objectContaining({accountId:'42',assignees:['morena@example.com'],general:false})));
 });
 it('goes back to the responsible after «Tarea general» is ticked, «Todos los vendedores» chosen and unticked (review N14)',async()=>{
  // Arrange
  mocks.postWork.mockResolvedValue({ok:true,ids:['1']});
  mocks.detail.mockResolvedValue({account:{id:'42',assignedUserEmail:'morena@example.com',referredToLeandro:false,referredOriginalOwnerEmail:null}});
  wrap(<NewTaskDialog admin selfEmail="admin@example.com" users={users} initialBusiness={{id:'42',code:'H42',name:'Hotel Sol'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  await within(dialog).findByText(/responsable \(Morena\)/);
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Mandar precios'}});
  // Act: general on, every seller, general off
  fireEvent.click(within(dialog).getByLabelText('Tarea general (sin negocio)'));
  fireEvent.click(within(dialog).getByLabelText('Todos los vendedores (2)'));
  fireEvent.click(within(dialog).getByLabelText('Tarea general (sin negocio)'));
  // Assert: the business scope is back with its responsible selected and «Crear tarea» enabled
  await waitFor(()=>expect(within(dialog).getByRole('button',{name:'Morena'}).getAttribute('aria-pressed')).toBe('true'));
  expect(within(dialog).queryByLabelText(/Todos los vendedores/)).toBeNull();
  const create=within(dialog).getByRole('button',{name:'Crear tarea'}) as HTMLButtonElement;
  expect(create.disabled).toBe(false);
  fireEvent.click(create);
  await waitFor(()=>expect(mocks.postWork).toHaveBeenCalledWith(expect.objectContaining({accountId:'42',assignees:['morena@example.com'],general:false})));
 });
 it('falls back to the admin when the responsible is inactive and says so (review N14)',async()=>{
  mocks.detail.mockResolvedValue({account:{id:'44',assignedUserEmail:'baja@example.com',referredToLeandro:false,referredOriginalOwnerEmail:null}});
  wrap(<NewTaskDialog admin selfEmail="admin@example.com" users={users} initialBusiness={{id:'44',code:'H44',name:'Quinta'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/^El responsable está inactivo: la tarea queda para vos\./)).toBeTruthy();
  expect(within(dialog).getByRole('button',{name:'Admin (vos)'}).getAttribute('aria-pressed')).toBe('true');
  expect(within(dialog).queryByRole('button',{name:'Morena'})).toBeNull();
  fireEvent.change(within(dialog).getByPlaceholderText('Ej.: Llamar para confirmar la visita'),{target:{value:'Revisar'}});
  expect((within(dialog).getByRole('button',{name:'Crear tarea'}) as HTMLButtonElement).disabled).toBe(false);
 });
 it('preselects the seller of a business in «Pedir ayuda» (owner decisions N14 and 2026-12-02)',async()=>{
  mocks.detail.mockResolvedValue({account:{id:'43',assignedUserEmail:'lucia@example.com',referredToLeandro:true,referralMode:'help',referredOriginalOwnerEmail:'lucia@example.com'}});
  wrap(<NewTaskDialog admin selfEmail="admin@example.com" users={users} initialBusiness={{id:'43',code:'H43',name:'Camping'}} onClose={()=>{}}/>);
  const dialog=await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/responsable \(Lucía\)/)).toBeTruthy();
  expect(within(dialog).getByRole('button',{name:'Lucía'}).getAttribute('aria-pressed')).toBe('true');
  expect(within(dialog).queryByRole('button',{name:'Morena'})).toBeNull();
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

describe('otherAssigneeLabel (review: no other names for sellers)',()=>{
 it('says who has someone else\'s task without naming her',()=>{
  expect(otherAssigneeLabel({task:{mine:false,assigneeKind:'admin'}})).toBe('La tiene el admin');
  expect(otherAssigneeLabel({task:{mine:false,assigneeKind:'seller'}})).toBe('La tiene otro vendedor');
  expect(otherAssigneeLabel({task:{mine:true,assigneeKind:'mine'}})).toBeNull();
  expect(otherAssigneeLabel({task:{mine:false,assigneeKind:'none'}})).toBeNull();
 });
});
