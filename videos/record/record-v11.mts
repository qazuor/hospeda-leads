import { recordTake } from './lib/take.js';

/**
 * Video 11 «Mis tareas y calendario», desktop. Script: guiones/v11.md. Checkpoint 10 (`npm run seed -- 10`): El Ceibo «Interesado»
 * with «Seguir con la propuesta» today, Hostería del Lago «Contactado» with «Volver a contactar» tomorrow.
 */
const take = await recordTake({ video: 'v11', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const nav = page.getByRole('navigation').first();
const ceibo = main.getByRole('listitem').filter({ hasText: 'Seguir con la propuesta' });
const postpone = page.getByRole('dialog', { name: 'Posponer tarea' });

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  const tasksLink = nav.getByRole('link', { name: /^Mis tareas/ });
  await take.say('En «Mis tareas» está todo lo que tenés que hacer, con negocio o sin él.', tasksLink);
  await take.go(tasksLink, () => ceibo.waitFor());
  await take.say('Están agrupadas: «Vencidas», hoy, «Esta semana» y «Más adelante».', [main.getByRole('heading', { name: /^Hoy/ }), main.getByRole('heading', { name: /^Esta semana/ })]);
  await take.say('Hoy te toca El Ceibo: «Seguir con la propuesta».', ceibo);
  await take.say('«Automática» quiere decir que la agendó el CRM cuando registraste la comunicación.', ceibo.getByText('Automática', { exact: true }));
  await take.say('Si hablaste con el negocio, no la cierres a mano: registrá la comunicación y se cierra sola.', ceibo);

  const postponeButton = ceibo.getByRole('button', { name: 'Posponer', exact: true });
  await take.say('Hoy no llegás a llamarla. Tocá «Posponer».', postponeButton);
  await take.go(postponeButton, () => postpone.waitFor());
  const why = postpone.getByRole('group', { name: '¿Por qué la posponés?' });
  await take.say('Elegí por qué la posponés. Queda anotado en la historia del negocio.', why);
  await take.tap(why.getByRole('button', { name: 'No llegué', exact: true }));
  await take.say('Ojo: con «Otro» tenés que escribir el motivo.', [why.getByRole('button', { name: 'Otro', exact: true }), why.getByRole('textbox', { name: 'Motivo' })]);
  const when = postpone.getByRole('group', { name: '¿Para cuándo?' });
  const inThreeDays = when.getByRole('button', { name: /^En 3 días · / });
  // «vie 11/12»: the same day label the calendar uses for its cells.
  const newDay = ((await inThreeDays.innerText()).split('·')[1] ?? '').trim();
  await take.say('Elegí para cuándo. Acá, «En 3 días».', when);
  await take.tap(inThreeDays);
  const confirm = postpone.getByRole('button', { name: 'Posponer', exact: true });
  await take.say('Tocá «Posponer».', [postpone.getByRole('heading', { name: 'Posponer tarea' }), confirm]);
  await take.clear();
  await take.go(confirm, () => postpone.waitFor({ state: 'hidden' }));
  const group = main.getByRole('region').filter({ hasText: 'Seguir con la propuesta' });
  await ceibo.getByRole('button', { name: /Posponer$/ }).first().waitFor();
  await take.say('La tarea pasó a dentro de 3 días. Ya no figura para hoy.', group);
  await take.say('Ojo: posponer no es contactar. El Ceibo sigue en «Interesado».', ceibo);

  const views = main.getByRole('group', { name: 'Vista' });
  await take.say('Para ver el mes entero, tocá «Calendario».', views);
  const calendar = main.getByRole('grid', { name: 'Calendario de tareas' });
  await take.go(views.getByRole('button', { name: 'Calendario', exact: true }), () => calendar.waitFor());
  await take.say('Cada día muestra sus tareas. Las vencidas y las automáticas tienen su color.', calendar);
  const cell = calendar.getByRole('gridcell', { name: new RegExp(`^${newDay}:`) });
  await take.say('Tocá un día para ver el detalle.', cell);
  const day = page.getByRole('dialog', { name: newDay });
  await take.go(cell, () => day.waitFor());
  const add = day.getByRole('button', { name: 'Agregar tarea', exact: true });
  await take.say('Desde acá también podés tocar «Hecha», «Posponer» o «Agregar tarea».', day);
  await take.say('Sumá una tarea sin negocio: tocá «Agregar tarea».', add);
  const form = page.getByRole('dialog', { name: 'Nueva tarea' });
  await take.go(add, () => form.waitFor());
  const what = form.getByRole('textbox', { name: '¿Qué hay que hacer?' });
  const general = form.getByRole('checkbox', { name: 'Tarea general (sin negocio)' });
  await take.say('Escribí qué hay que hacer y marcá «Tarea general (sin negocio)».', [what, general]);
  await take.type(what, 'Imprimir folletos para las visitas');
  await take.tap(general, { settle: 500 });
  const create = form.getByRole('button', { name: 'Crear tarea', exact: true });
  await take.say('El día ya viene elegido. Tocá «Crear tarea».', [form.getByRole('group', { name: '¿Cuándo?' }), create]);
  await take.clear();
  const twoTasks = calendar.getByRole('gridcell', { name: new RegExp(`^${newDay}: 2 tareas`) });
  await take.go(create, async () => { await form.waitFor({ state: 'hidden' }); if (await day.isVisible()) await day.getByRole('button', { name: 'Cerrar' }).last().click(); await twoTasks.waitFor(); });
  await take.say('Listo: la tarea quedó en ese día, junto con las demás.', twoTasks);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
