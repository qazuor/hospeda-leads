import { recordTake } from './lib/take.js';

/**
 * Video 11M «Mis tareas y calendario», phone. Script: guiones/v11.md («Versión celular (11M)»). Checkpoint 10 (`npm run seed -- 10`).
 * On the phone a row has no «Posponer» button: its date opens the same «Posponer tarea» dialog.
 */
const take = await recordTake({ video: 'v11m', device: 'mobile' });
const { page } = take;
const main = page.locator('main');
const tab = (name: RegExp) => page.getByRole('link', { name }).last();
const bottomBar = () => tab(/^Inicio$/).locator('xpath=ancestor::nav[1]');
const ceibo = main.getByRole('listitem').filter({ hasText: 'Seguir con la propuesta' });
const postpone = page.getByRole('dialog', { name: 'Posponer tarea' });

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('En «Tareas» está todo lo que tenés que hacer, con negocio o sin él.', bottomBar());
  await take.go(tab(/^Tareas/), () => ceibo.waitFor());
  await take.say('Están agrupadas: «Vencidas», hoy, «Esta semana» y «Más adelante».', [main.getByRole('heading', { name: /^Hoy/ }), main.getByRole('heading', { name: /^Esta semana/ })]);
  await take.say('Hoy te toca El Ceibo: «Seguir con la propuesta». La agendó el CRM: «Automática».', ceibo);
  await take.say('Si hablaste con el negocio, registrá la comunicación: la tarea se cierra sola.', ceibo);

  const date = ceibo.getByRole('button', { name: /Posponer$/ });
  await take.say('Hoy no llegás. Tocá la fecha, «Hoy», para posponerla.', date);
  await take.go(date, () => postpone.waitFor());
  const why = postpone.getByRole('group', { name: '¿Por qué la posponés?' });
  await take.say('Elegí por qué la posponés: «No llegué».', why);
  await take.tap(why.getByRole('button', { name: 'No llegué', exact: true }));
  const when = postpone.getByRole('group', { name: '¿Para cuándo?' });
  const inThreeDays = when.getByRole('button', { name: /^En 3 días · / });
  // «vie 11/12»: the same day label the calendar uses for its cells.
  const newDay = ((await inThreeDays.innerText()).split('·')[1] ?? '').trim();
  await take.say('Y para cuándo: «En 3 días».', when);
  await take.tap(inThreeDays);
  await take.clear();
  await take.go(postpone.getByRole('button', { name: 'Posponer', exact: true }), () => postpone.waitFor({ state: 'hidden' }));
  await ceibo.getByRole('button', { name: /^Vie|^Sáb|^Dom|^Lun|^Mar|^Mié|^Jue/ }).first().waitFor();
  await take.say('La tarea pasó a dentro de 3 días. El Ceibo sigue en «Interesado».', main.getByRole('region').filter({ hasText: 'Seguir con la propuesta' }));

  const views = main.getByRole('group', { name: 'Vista' });
  await take.say('Arriba podés pasar a «Calendario» para ver el mes.', views);
  const calendar = main.getByRole('grid', { name: 'Calendario de tareas' });
  await take.go(views.getByRole('button', { name: 'Calendario', exact: true }), () => calendar.waitFor());
  const cell = calendar.getByRole('gridcell', { name: new RegExp(`^${newDay}:`) });
  await take.say('Tocá un día para ver sus tareas o agregar una.', [calendar, cell]);
  const day = page.getByRole('dialog', { name: newDay });
  await take.go(cell, () => day.waitFor());
  const form = page.getByRole('dialog', { name: 'Nueva tarea' });
  await take.go(day.getByRole('button', { name: 'Agregar tarea', exact: true }), () => form.waitFor());
  const what = form.getByRole('textbox', { name: '¿Qué hay que hacer?' });
  const general = form.getByRole('checkbox', { name: 'Tarea general (sin negocio)' });
  await take.say('Una tarea sin negocio: marcá «Tarea general (sin negocio)».', [what, general]);
  await take.type(what, 'Imprimir folletos para las visitas');
  await take.tap(general, { settle: 500 });
  await take.clear();
  // Creating closes both dialogs: the day shows two tasks, and tapping it again shows them.
  const twoTasks = calendar.getByRole('gridcell', { name: new RegExp(`^${newDay}: 2 tareas`) });
  await take.go(form.getByRole('button', { name: 'Crear tarea', exact: true }), async () => { await form.waitFor({ state: 'hidden' }); if (await day.isVisible()) await day.getByRole('button', { name: 'Cerrar' }).last().click(); await twoTasks.waitFor(); });
  await take.look(twoTasks);
  await take.hold(800);
  await take.go(twoTasks, () => day.getByText('Imprimir folletos para las visitas').waitFor());
  await take.say('Listo: la tarea quedó en ese día.', day);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
