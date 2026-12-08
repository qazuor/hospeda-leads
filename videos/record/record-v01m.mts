import { recordTake } from './lib/take.js';

/** Video 1M «Bienvenida y recorrido», phone. Script: guiones/v01.md, «Versión celular (1M)». Checkpoint 0. */
const take = await recordTake({ video: 'v01m', device: 'mobile' });
const { page } = take;
const tab = (name: RegExp) => page.getByRole('link', { name }).last();
const bottomBar = () => tab(/^Inicio$/).locator('xpath=ancestor::nav[1]');

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('Este es el CRM de Hospeda: acá anotás con quién hablaste y qué te toca hacer.', null);
  await take.say('Arrancás siempre en «Inicio»: tus números y lo que tenés para hoy.', [page.getByRole('heading', { name: /^Hola,/ }), page.getByRole('heading', { name: 'Tus números' })]);
  await take.say('En el celular, el menú está abajo: «Inicio», «Negocios», «Tareas» y «Bandeja».', bottomBar());

  await take.say('En «Negocios» están los negocios a tu nombre.', bottomBar());
  await take.go(tab(/^Negocios$/), () => page.getByText('Hostería del Lago', { exact: true }).first().waitFor());
  await take.say('Cada fila muestra el estado, el último contacto y el próximo paso.', [page.getByText('Hostería del Lago', { exact: true }).first(), page.getByText('Cabañas Brisa del Palmar', { exact: true }).first()]);

  await take.say('En «Tareas» está lo que tenés que hacer, día por día.', bottomBar());
  await take.go(tab(/^Tareas/), () => page.getByRole('link', { name: 'Hostería del Lago' }).first().waitFor());
  await take.say('En «Bandeja», los mensajes de los negocios.', bottomBar());
  await take.go(tab(/^Bandeja$/), () => page.getByRole('heading', { name: /Bandeja/ }).first().waitFor());
  await take.say('Lo demás está en «Más».', bottomBar());
  const sections = page.getByRole('navigation', { name: 'Más secciones' });
  await take.go(tab(/^Más$/), () => sections.waitFor());
  await take.say('Acá están «Material», «Ganancias», «Mis estadísticas», «Ayuda» y «Configuración».', sections);
  await take.say('Y abajo, con «Cerrar sesión», salís de tu cuenta.', page.getByRole('button', { name: 'Cerrar sesión' }));
  await take.say('Para buscar un negocio, tocá la lupa de arriba.', page.getByRole('button', { name: 'Abrir accesos rápidos' }).filter({ visible: true }).first().locator('xpath=ancestor::header[1]'));

  await take.say('Las palabras del CRM están en «Ayuda».', sections.getByRole('link', { name: 'Ayuda' }));
  const article = page.getByRole('link', { name: /Qué significa cada cosa/ }).first();
  await take.go(sections.getByRole('link', { name: 'Ayuda' }), () => article.waitFor());
  const negocio = page.getByText(/^Negocio: el comercio/).first();
  await take.go(article, () => negocio.waitFor());
  await take.say('Negocio es el comercio. Persona es alguien del negocio con quien hablás.', [negocio, page.getByText(/^Persona: alguien del negocio/).first()]);
  await take.say('El estado cambia cuando registrás una comunicación. Una nota no es un contacto.', [page.getByText(/^Estado: en qué punto/).first(), page.getByText(/^Nota: un texto libre/).first()]);

  await take.go(tab(/^Inicio$/), () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('En el celular no hace falta ningún script: registrás todo a mano.', null);
  await take.clear();
  await take.hold(600);
} finally {
  await take.close();
}
