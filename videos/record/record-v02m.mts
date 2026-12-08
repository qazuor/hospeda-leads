import { recordTake } from './lib/take.js';

/** Video 2M «Tu rutina diaria: Inicio y la lupa», phone. Script: guiones/v02.md, «Versión celular (2M)». Checkpoint 8. */
const take = await recordTake({ video: 'v02m', device: 'mobile' });
const { page } = take;
const home = () => page.getByRole('heading', { name: /^Hola,/ }).waitFor();
const region = (name: string) => page.getByRole('region', { name, exact: true });
const homeTab = page.getByRole('link', { name: /^Inicio$/ }).last();
const bottomBar = homeTab.locator('xpath=ancestor::nav[1]');
const lens = page.getByRole('button', { name: 'Abrir accesos rápidos' }).filter({ visible: true }).first();
const palette = page.getByRole('dialog', { name: 'Accesos rápidos' });
const paletteBox = palette.getByRole('textbox', { name: 'Buscar opciones' });
const taskRow = region('Tareas').getByRole('listitem').filter({ hasText: 'Hostería del Lago' });
const replyRow = region('Últimos mensajes').getByRole('link', { name: /Cabañas Brisa del Palmar/ });

try {
  await take.start('/', home);
  await take.say('Cada mañana, empezá por «Inicio». En una pantalla ves qué hacer primero.', null);
  await take.say('«Tus números» muestra cómo venís esta semana.', region('Tus números'));
  await take.say('En «Para hoy y mañana» van primero las vencidas, después las de hoy y las de mañana.', region('Tareas'));
  await take.say('Ahí está la de Hostería del Lago: contactarla hoy.', taskRow);
  await take.say('Cuando terminás una tarea, tocás «Hecha». Si hablaste con el negocio, registralo.', [taskRow, taskRow.getByRole('button', { name: 'Hecha' })]);
  await take.say('«Últimos mensajes» muestra lo último que te escribió cada negocio.', region('Últimos mensajes'));
  await take.say('Ojo: un negocio que te escribió espera respuesta. Atendelo antes que las tareas.', replyRow);

  await take.say('Para buscar, tocá la lupa de arriba.', lens.locator('xpath=ancestor::header[1]'));
  await take.go(lens, () => paletteBox.waitFor());
  await take.say('Escribí el nombre, el código, el teléfono o la ciudad del negocio.', paletteBox);
  await take.type(paletteBox, 'Lago');
  const result = palette.getByRole('button', { name: /^Hostería del Lago/ });
  await result.waitFor();
  await take.say('Tocá el negocio y se abre su ficha.', result);
  await take.go(result, () => page.getByRole('heading', { name: 'Hostería del Lago' }).first().waitFor());
  await take.clear();
  await take.hold(1500);

  await take.say('Antes de irte, fijate que no queden tareas de hoy sin «Hecha» o sin nueva fecha.', bottomBar);
  await take.go(homeTab, home);
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
