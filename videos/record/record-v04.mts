import { recordTake } from './lib/take.js';

/** Video 4 «La ficha del negocio», desktop. Script: guiones/v04.md. Checkpoint 3 (`npm run seed -- 3`). */
const take = await recordTake({ video: 'v04', device: 'desktop' });
const { page } = take;
const heading = page.getByRole('heading', { name: /^Casa de Campo El Ceibo/ });
const status = page.getByRole('button', { name: /^Estado: Nuevo/ });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const region = (name: string) => page.getByRole('region', { name, exact: true });
const personDialog = page.getByRole('dialog', { name: 'Persona de contacto' });
const noteDialog = page.getByRole('dialog', { name: 'Agregar nota' });
const note = 'Prefiere que le escriban a la tarde';

try {
  // The seeded id changes on every seed: open the business from the list before the capture starts.
  await take.start('/accounts', async () => { await page.getByRole('link', { name: 'Casa de Campo El Ceibo' }).first().click(); await heading.waitFor(); });
  await take.say('La ficha junta todo lo de un negocio: datos, historia y tareas.', null);
  await take.say('Arriba ves el nombre, el código, el estado y quién lo tiene a cargo.', [heading, status, page.getByText(/A cargo de Sofía Medina/)]);
  await take.say('Los botones grandes son los canales: «WhatsApp», «Llamar», «Instagram» y «Email».', [button('WhatsApp'), button('Agregar email')]);
  await take.say('Si falta un dato, el botón te ofrece cargarlo. Acá, «Agregar email».', button('Agregar email'));
  await take.say('Ojo: abrir un canal no es un contacto. Lo que pasó lo anotás con «Registrar comunicación».', button('Registrar comunicación'));
  await take.say('Al lado está «Agregar nota», para lo que querés recordar.', [button('Registrar comunicación'), button('Agregar nota')]);
  await take.say('En «Historia» queda todo lo que pasó, lo más nuevo arriba. Por ahora, solo que lo cargaste.', region('Historia'));
  await take.say('En «Datos» están los teléfonos, la dirección y las personas del negocio.', region('Datos'));

  const people = button('Personas del negocio');
  await take.say('Sumá a la dueña. Abrí «Personas del negocio» y tocá «Agregar persona».', people);
  await take.tap(people, { settle: 600 });
  await take.go(button('Agregar persona'), () => personDialog.waitFor());
  const name = personDialog.getByRole('textbox', { name: 'Nombre de la persona' });
  const role = personDialog.getByRole('combobox', { name: 'Cargo' });
  await take.say('Cargá su nombre y su cargo. Laura es la dueña: «Propietario/a».', [name, role]);
  await take.type(name, 'Laura Benítez');
  await take.tap(role, { settle: 300 });
  await role.selectOption('Propietario/a');
  await take.hold(600);
  const phone = personDialog.getByRole('textbox', { name: 'Teléfono' });
  await take.say('Y su «Teléfono», para escribirle directo a ella.', phone);
  await take.type(phone, '3447 000001');
  const save = personDialog.getByRole('button', { name: 'Guardar', exact: true });
  await take.say('Guardá.', [personDialog.getByRole('heading', { name: 'Persona de contacto' }), save]);
  await take.clear();
  await take.go(save, () => personDialog.waitFor({ state: 'hidden' }));
  const laura = region('Datos').getByText('Laura Benítez').first();
  await laura.waitFor();
  await take.say('Laura quedó como persona del negocio. Un negocio puede tener varias.', region('Datos'));

  await take.say('Ahora una nota: algo que querés recordar para la próxima.', button('Agregar nota'));
  await take.go(button('Agregar nota'), () => noteDialog.waitFor());
  const noteBox = noteDialog.getByRole('textbox', { name: 'Nota' });
  const saveNote = noteDialog.getByRole('button', { name: 'Guardar nota' });
  await take.say('Escribila y tocá «Guardar nota».', [noteBox, saveNote]);
  await take.type(noteBox, note);
  await take.clear();
  await take.go(saveNote, () => noteDialog.waitFor({ state: 'hidden' }));
  const noteRow = region('Historia').getByRole('listitem').filter({ hasText: note });
  await noteRow.waitFor();
  await take.say('La nota quedó en «Historia».', noteRow);
  await take.say('Ojo: una nota no cuenta como contacto. El Ceibo sigue en «Nuevo».', [heading, status, noteRow]);
  await take.say('En «Tareas» vas a ver lo que tenés pendiente con este negocio.', region('Tareas'));

  const more = button('Más acciones');
  await take.say('En «Más acciones» están los casos especiales. Los ves en el video 12.', more);
  await take.tap(more, { settle: 400 });
  await take.look(page.getByRole('menu', { name: 'Más acciones' }));
  await take.hold(1500);
  await page.keyboard.press('Escape');
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
