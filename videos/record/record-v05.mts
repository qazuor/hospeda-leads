import { recordTake } from './lib/take.js';

/** Video 5 «Mis negocios: buscar, filtrar y vistas», desktop. Script: guiones/v05.md. Checkpoint 4 (`npm run seed -- 4`). */
const take = await recordTake({ video: 'v05', device: 'desktop' });
const { page } = take;
const hero = 'Casa de Campo El Ceibo';
const search = page.getByRole('textbox', { name: 'Buscar por nombre, código, teléfono o calle' });
const chips = page.getByRole('group', { name: 'Filtrar por' });
const chip = (name: RegExp) => chips.getByRole('button', { name });
const select = (name: string) => page.getByRole('combobox', { name, exact: true });
const modes = page.getByRole('radiogroup', { name: 'Modo de la lista' });
const mode = (name: string) => modes.getByText(name, { exact: true });
const heroRow = page.getByRole('row').filter({ has: page.getByRole('link', { name: hero }) });
const dialog = page.getByRole('dialog', { name: 'Filtrar negocios' });
const fields = dialog.getByRole('combobox', { name: 'Campo del filtro' });
const values = dialog.getByRole('combobox', { name: 'Valor del filtro' });
const addBlock = () => dialog.getByRole('button', { name: 'Agregar otro filtro (y)' }).last();

/** Picks an option of a native select with the cursor on it (the browser's own dropdown is not part of the capture). */
async function pick(target: ReturnType<typeof select>, option: string): Promise<void> {
  await take.tap(target, { settle: 250 });
  await target.selectOption(option);
  await take.hold(600);
}

try {
  await take.start('/accounts', () => heroRow.waitFor());
  await take.say('En «Mis negocios» están todos los negocios a tu nombre. Así encontrás a quién contactar.', null);
  await take.say('Buscá por nombre, código, teléfono o calle.', search);
  await take.type(search, 'Ceibo');
  await page.getByRole('status').filter({ hasText: /Mostrando 1 de/ }).waitFor();
  await take.say('Ahí está El Ceibo: estado, «Último contacto» y «Próximo paso».', heroRow);
  await take.say('Con los íconos de «Contactar» le escribís o lo llamás sin abrir la ficha.', heroRow.getByRole('group', { name: `Contactar a ${hero}` }));
  await take.say('Ojo: abrir un canal no cuenta como contacto. El último contacto no cambia.', heroRow.getByRole('cell').nth(2));

  await take.tap(search, { settle: 200 });
  await search.fill('');
  await take.say('Arriba están los filtros rápidos. Cada uno dice cuántos negocios tiene.', chips);
  await take.say('«Nunca contactados»: los que todavía no tienen ningún contacto. El Ceibo está acá.', chip(/^Nunca contactados/));
  await take.tap(chip(/^Nunca contactados/), { settle: 1200 });
  await take.say('«Te respondieron» junta los que tienen mensajes sin leer. Empezá por ahí.', chip(/^Te respondieron/));
  await take.tap(chip(/^Te respondieron/), { settle: 1200 });
  await take.say('«Ordenar por» cambia el orden. «Lo urgente primero» pone arriba lo que no puede esperar.', select('Ordenar por'));
  await take.tap(select('Ordenar por'), { settle: 900 });
  await page.keyboard.press('Escape');
  await take.say('También podés filtrar por «Ciudad» y «Rubro».', [select('Ciudad'), select('Rubro')]);
  await pick(select('Ciudad'), 'Colón');

  await take.say('¿Necesitás algo más fino? Pasá a «Avanzado». El CRM se acuerda de cuál usaste.', modes);
  const editFilters = page.getByRole('button', { name: 'Editar filtros' });
  await take.go(mode('Avanzado'), () => editFilters.waitFor());
  await take.say('Ojo: «Responsable: vos (fijo)» no se puede quitar. Siempre ves solo lo tuyo.', page.getByText(/^Responsable: vos \(fijo\)/));
  await take.say('Tocá «Editar filtros» y armá las condiciones que quieras.', editFilters);
  await take.go(editFilters, () => dialog.waitFor());

  await take.say('Por ejemplo: Ciudad es Colón y Estado es Nuevo.', [dialog.getByRole('heading', { name: 'Filtrar negocios' }), addBlock()]);
  await take.tap(addBlock(), { settle: 400 });
  await pick(fields.nth(1), 'Ciudad');
  await pick(values.nth(1), 'Colón');
  await take.tap(addBlock(), { settle: 400 });
  await pick(fields.nth(2), 'Estado del negocio');
  await pick(values.nth(2), 'Nuevo');
  await take.look([fields.nth(1), values.nth(2)]);

  const saveAsView = dialog.getByRole('button', { name: 'Aplicar y guardar como vista' });
  await take.say('¿Lo vas a usar seguido? Guardalo como vista.', saveAsView);
  const nameDialog = page.getByRole('dialog', { name: 'Guardar como vista' });
  await take.go(saveAsView, () => nameDialog.waitFor());
  const viewName = nameDialog.getByRole('textbox', { name: 'Nombre de la vista' });
  await take.say('Ponele un nombre que entiendas.', viewName);
  await take.type(viewName, 'Nuevos de Colón');
  await take.clear();
  const myView = page.getByRole('button', { name: 'Aplicar vista personal Nuevos de Colón' });
  await take.go(nameDialog.getByRole('button', { name: 'Guardar vista' }), () => myView.waitFor());
  await take.say('Listo: la vista quedó guardada con sus filtros. Otro día la abrís en un toque.', [myView, page.getByRole('status').filter({ hasText: /negocios cargados/ })]);

  await take.say('Para volver a la lista simple, tocá «Básico».', modes);
  await take.go(mode('Básico'), () => chips.waitFor());
  await take.clear();
  await take.hold(2200);
} finally {
  await take.close();
}
