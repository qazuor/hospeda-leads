import { recordTake } from './lib/take.js';

/** Video 1 «Bienvenida y recorrido», desktop. Script: guiones/v01.md. Checkpoint 0 (`npm run seed -- 0`). */
const take = await recordTake({ video: 'v01', device: 'desktop' });
const { page } = take;
const link = (name: string | RegExp) => page.getByRole('navigation').first().getByRole('link', { name });

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('Este es el CRM de Hospeda: acá anotás con quién hablaste y qué te toca hacer.', null);
  await take.say('Arrancás siempre en «Inicio»: tus números y lo que tenés para hoy.', [page.getByRole('heading', { name: /^Hola,/ }), page.getByText('Tareas para hoy', { exact: true })]);
  await take.say('A la izquierda está el menú. Lo de todos los días va arriba.', [link('Inicio'), link('Bandeja')]);

  await take.say('«Mis negocios» son los negocios a tu nombre. Solo ves los tuyos.', link('Mis negocios'));
  await take.go(link('Mis negocios'), () => page.getByRole('heading', { name: 'Mis negocios' }).waitFor());
  await take.say('Cada fila muestra el estado, el «Último contacto» y el «Próximo paso».', [page.getByText(/^último contacto$/i).first(), page.getByText('Hostería del Lago', { exact: true }).first(), page.getByText('Termas del Molino', { exact: true }).first(), page.getByText(/^próximo paso$/i).first()]);

  await take.say('En «Mis tareas» está lo que tenés que hacer, día por día.', link(/^Mis tareas/));
  await take.go(link(/^Mis tareas/), () => page.getByRole('heading', { name: /Mis tareas/ }).first().waitFor());
  await take.say('En la «Bandeja» ves los mensajes de los negocios, una fila por negocio.', link('Bandeja'));
  await take.go(link('Bandeja'), () => page.getByRole('heading', { name: /Bandeja/ }).first().waitFor());

  await take.say('Más abajo: «Material», «Ganancias» y «Mis estadísticas».', [link('Material'), link('Mis estadísticas')]);
  await take.say('Y al pie, «Ayuda» y «Configuración».', [link('Ayuda'), link('Configuración')]);
  await take.say('Arriba está el buscador. Con Ctrl+K abrís un negocio o una sección al toque.', page.getByRole('button', { name: 'Abrir accesos rápidos' }).filter({ visible: true }).first());

  await take.say('Las palabras del CRM están en «Ayuda». Vamos a ver qué significa cada una.', link('Ayuda'));
  const search = page.getByPlaceholder(/no respondió/);
  await take.go(link('Ayuda'), () => search.waitFor());
  await take.say('Elegí un tema o buscá lo que necesites.', [search, page.getByRole('link', { name: /Dónde encuentro cada cosa/ })]);
  await take.type(search, 'significa');
  const negocio = page.getByText(/^Negocio: el comercio/).first();
  await take.go(page.getByRole('link', { name: /Qué significa cada cosa/ }).first(), () => negocio.waitFor());
  await take.say('Negocio es el comercio. Persona es alguien del negocio con quien hablás.', [negocio, page.getByText(/^Persona: alguien del negocio/).first()]);
  await take.say('El estado dice en qué punto está el negocio. Cambia cuando registrás una comunicación.', page.getByText(/^Estado: en qué punto/).first());
  await take.say('Ojo: una nota no es un contacto. Sirve para acordarte de algo.', page.getByText(/^Nota: un texto libre/).first());

  await take.go(link('Inicio'), () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('En la computadora, el CRM te pide el script de WhatsApp. Lo instalás en el próximo video.', null);
  await take.clear();
  await take.hold(600);
} finally {
  await take.close();
}
