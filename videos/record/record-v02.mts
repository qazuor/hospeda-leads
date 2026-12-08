import { recordTake } from './lib/take.js';

/** Video 2 «Tu rutina diaria: Inicio y Ctrl+K», desktop. Script: guiones/v02.md. Checkpoint 8 (`npm run seed -- 8`). */
const take = await recordTake({ video: 'v02', device: 'desktop' });
const { page } = take;
const nav = (name: string) => page.getByRole('navigation').first().getByRole('link', { name });
const home = () => page.getByRole('heading', { name: /^Hola,/ }).waitFor();
const region = (name: string) => page.getByRole('region', { name, exact: true });
const palette = page.getByRole('dialog', { name: 'Accesos rápidos' });
const paletteBox = palette.getByRole('textbox', { name: 'Buscar opciones' });
const taskRow = region('Tareas').getByRole('listitem').filter({ hasText: 'Hostería del Lago' });
const replyRow = region('Últimos mensajes').getByRole('link', { name: /Cabañas Brisa del Palmar/ });

try {
  await take.start('/', home);
  await take.say('Cada mañana, empezá por «Inicio». En una pantalla ves qué hacer primero.', null);
  await take.say('Si hay «Avisos», leelos primero: un negocio te respondió o el admin decidió algo.', region('Avisos'));
  await take.say('«Tus números» muestra cómo venís esta semana.', region('Tus números'));
  await take.say('«Tareas para hoy» cuenta solo las de hoy. Las vencidas se ven abajo.', page.getByText('Tareas para hoy', { exact: true }).locator('xpath=..'));
  await take.say('En «Para hoy y mañana» van primero las vencidas, después las de hoy y las de mañana.', region('Tareas'));
  await take.say('Ahí está la de Hostería del Lago: contactarla hoy.', taskRow);
  await take.say('Cuando terminás una tarea, tocás «Hecha». Si hablaste con el negocio, registralo.', [taskRow, taskRow.getByRole('button', { name: 'Hecha' })]);
  await take.say('«Últimos mensajes» muestra lo último que te escribió cada negocio.', region('Últimos mensajes'));
  await take.say('Ojo: un negocio que te escribió espera respuesta. Atendelo antes que las tareas.', replyRow);
  await take.say('Con «Ir a la bandeja» abrís la conversación completa.', [region('Últimos mensajes').getByRole('heading'), region('Últimos mensajes').getByRole('link', { name: 'Ir a la bandeja' })]);

  const shortcuts = region('Por dónde seguir');
  const never = shortcuts.getByRole('link', { name: /^Nunca contactados/ });
  await take.say('«Atajos a tus negocios» te lleva directo a cada grupo de «Mis negocios».', shortcuts);
  await take.say('Por ejemplo, «Nunca contactados»: los negocios a los que todavía no les hablaste.', never);
  await take.go(never, () => page.getByRole('heading', { name: 'Mis negocios' }).waitFor());
  await take.hold(1200);

  await take.say('Para abrir algo rápido, apretá Ctrl+K desde cualquier pantalla.', page.getByRole('button', { name: 'Abrir accesos rápidos' }).filter({ visible: true }).first());
  await take.go(() => page.keyboard.press('Control+K'), () => paletteBox.waitFor());
  await take.say('Escribí el nombre, el código, el teléfono o la ciudad del negocio.', paletteBox);
  await take.type(paletteBox, 'Lago');
  const result = palette.getByRole('button', { name: /^Hostería del Lago/ });
  await result.waitFor();
  await take.say('Primero salen tus negocios, con sus tareas pendientes. Enter y lo abrís.', [palette.getByRole('group', { name: 'Tus negocios' }), result]);
  await take.go(() => page.keyboard.press('Enter'), () => page.getByRole('heading', { name: 'Hostería del Lago' }).first().waitFor());
  await take.clear();
  await take.hold(1800);

  await take.go(() => page.keyboard.press('Control+K'), () => paletteBox.waitFor());
  await take.type(paletteBox, 'tarea');
  const newTask = palette.getByRole('button', { name: /^Nueva tarea/ });
  await newTask.waitFor();
  // Framing the row with the hint line under it keeps «Nueva tarea» above the bottom caption.
  await take.say('También abre secciones y acciones. Escribí «tarea» y aparece «Nueva tarea».', [newTask, palette.getByText(/moverse · Enter abrir/)]);
  await take.say('Ojo: el buscador solo encuentra negocios a tu nombre.', paletteBox);
  await take.go(() => page.keyboard.press('Escape'), () => palette.waitFor({ state: 'hidden' }));

  await take.go(nav('Inicio'), home);
  await take.say('Antes de irte, fijate que no queden tareas de hoy sin «Hecha» o sin nueva fecha.', region('Para hoy y mañana'));
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
