import { recordTake } from './lib/take.js';

/** Video 3 «Agregar un negocio, con el aviso de duplicados», desktop. Script: guiones/v03.md. Checkpoint 2 (`npm run seed -- 2`). */
const take = await recordTake({ video: 'v03', device: 'desktop' });
const { page } = take;
const search = page.getByRole('textbox', { name: 'Nombre, teléfono o Instagram' });
const city = page.getByRole('combobox', { name: 'Ciudad', exact: true });
const lookAlike = page.getByRole('listitem').filter({ hasText: 'Casa Ceibo' }).filter({ hasText: 'Concordia' });
const field = (name: string) => page.getByRole('textbox', { name, exact: true });
const select = (name: string) => page.getByRole('combobox', { name, exact: true });

try {
  await take.start('/accounts', () => page.getByRole('heading', { name: 'Mis negocios' }).waitFor());
  await take.say('Conociste un negocio que no está en tu lista. Antes de cargarlo, el CRM busca si ya existe.', null);
  const add = page.getByRole('link', { name: /Agregar negocio/ }).filter({ visible: true }).first();
  await take.say('Tocá «Agregar negocio». También está en Ctrl+K.', add);
  await take.go(add, () => search.waitFor());

  await take.say('Primero buscamos si ya está cargado: nombre, teléfono o Instagram, y la ciudad.', [page.getByText('Primero buscamos si ya está cargado'), search, city]);
  await take.say('Escribí el nombre completo y elegí la ciudad.', [search, city]);
  await take.type(search, 'Casa de Campo El Ceibo');
  await take.tap(city, { settle: 400 });
  await take.tap(page.getByRole('option', { name: 'Colón', exact: true }), { settle: 1500 });
  await lookAlike.waitFor();
  await take.say('Apareció uno parecido: «Casa Ceibo», 95% parecido, pero en Concordia.', lookAlike);
  await take.say('Es de otra ciudad, así que solo te avisa. Si fuera el mismo, lo pedirías desde la fila.', [lookAlike, lookAlike.getByRole('button', { name: 'Pedir que me lo pasen' })]);
  await take.say('Ojo: en la misma ciudad, un nombre casi igual no te deja crearlo.', lookAlike);
  await take.say('Y si coincide el teléfono, el WhatsApp, el Instagram o el email, frena en cualquier ciudad.', lookAlike);
  const createNew = page.getByRole('button', { name: /^Crear .* nuevo$/ });
  await take.say('No es el mismo negocio. Tocá el botón de abajo para crearlo nuevo.', createNew);
  await take.go(createNew, () => page.getByRole('heading', { name: 'Nuevo negocio' }).waitFor());

  const rubro = select('Rubro *');
  await take.say('El nombre y la ciudad ya vienen cargados. Elegí el rubro.', [field('Nombre *'), select('Ciudad *'), rubro]);
  await take.tap(rubro, { settle: 300 });
  await rubro.selectOption('Alojamiento');
  await take.hold(600);
  const whatsapp = field('WhatsApp o celular');
  await take.say('Cargá el «WhatsApp o celular»: es el número con el que le vas a escribir.', whatsapp);
  await take.type(whatsapp, '3447 000001');
  await take.say('Si el teléfono ya está en otro negocio, el CRM te frena acá mismo.', whatsapp);
  await take.say('La persona y su cargo son opcionales. A Laura la sumás después, en la ficha.', [field('Nombre de la persona (opcional)'), select('Cargo (opcional)')]);
  const create = page.getByRole('button', { name: 'Crear negocio', exact: true });
  await take.say('El email, la dirección y la web los completás después. Tocá «Crear negocio».', [page.getByRole('heading', { name: 'Nuevo negocio' }), create]);
  await take.clear();
  const heading = page.getByRole('heading', { name: /^Casa de Campo El Ceibo/ });
  await take.go(create, () => heading.waitFor());
  await take.hold(1500);

  await take.say('Listo: El Ceibo quedó a tu nombre, en «Nuevo».', [heading, page.getByRole('button', { name: /^Estado: Nuevo/ }), page.getByText(/A cargo de Sofía Medina/)]);
  await take.say('Ojo: cargarlo no es contactarlo. No tiene tareas hasta que registres una comunicación.', page.getByRole('region', { name: 'Tareas' }));
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
