import type { Locator, Page } from 'playwright';
import { recordTake } from './lib/take.js';

/** Video 10 «Registrar una comunicación desde el celular». Each step: caption → camera to the block → finger → result. */
const base = process['env'].CRM_URL;
if (!base) throw new Error('Set CRM_URL to the locally running CRM origin.');
const take = await recordTake({ video: 'v10', device: 'mobile' });
const { page } = take;
/** Custom follow-up date of the second example: four days from today in Argentina (a day the presets don't offer). */
const pickDate = new Date(Date.now() + 4 * 86400000);
const pickPart = (part: 'day' | 'month' | 'year'): string => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', [part]: part === 'month' ? 'long' : 'numeric' }).format(pickDate);
/** Accessible name Mantine gives the calendar day, e.g. «11 diciembre 2026». */
const pickLabel = `${pickPart('day')} ${pickPart('month')} ${pickPart('year')}`;

const dialog = (p: Page): Locator => p.getByLabel('Registrar comunicación');
const option = (p: Page, name: string): Locator => dialog(p).getByRole('button', { name, exact: true });
const step = (p: Page, name: RegExp): Locator => dialog(p).getByRole('group', { name });
/** The card of a task list row: the closest ancestor that also holds the row's «Hecha» button. */
const taskRow = (title: Locator): Locator => title.locator('xpath=ancestor::*[.//button[normalize-space()="Hecha"]][1]');

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  await take.say('¿Hablaste con un negocio por teléfono, en persona o por WhatsApp desde el celular? Registralo acá.', null);

  const businessesNav = page.getByRole('link', { name: /^Negocios/ }).last();
  await take.say('Buscá el negocio con el que hablaste.', businessesNav.locator('xpath=ancestor::nav[1]'));
  const search = page.getByRole('textbox', { name: /buscar/i }).first();
  await take.go(businessesNav, () => search.waitFor());
  await take.type(search, 'Ceibo', { region: search });
  const business = page.getByText('Casa de Campo El Ceibo', { exact: true }).first();
  const register = page.getByRole('button', { name: 'Registrar comunicación' });
  await take.look(business.locator('xpath=..'));
  await take.go(business, () => register.waitFor());

  await take.say('En la ficha, tocá «Registrar comunicación».', [page.getByRole('button', { name: 'Llamar' }), register]);
  await take.tap(register);
  await step(page, /Cómo fue/).waitFor();

  await take.say('Primero: ¿cómo fue? Hoy lo visitaste en persona.', step(page, /Cómo fue/));
  await take.tap(option(page, 'En persona'));
  await take.say('Después: ¿qué pasó? Laura quiere saber más: «Le interesa».', step(page, /Qué pasó/));
  await take.tap(option(page, 'Le interesa'));
  await take.say('Elegí para cuándo agendar el próximo contacto. Acá, «En 3 días».', step(page, /Cuándo|Seguimiento/));
  await take.tap(option(page, 'En 3 días'));
  const note = page.getByRole('textbox', { name: 'Nota (opcional)' });
  await take.say('Si querés, dejá una nota. Te va a servir la próxima vez.', note.locator('xpath=..'));
  await take.type(note, 'Tiene 3 cabañas, quiere ver precios');
  const save = page.getByRole('button', { name: 'Guardar', exact: true });
  await take.say('Antes de guardar, ves cómo va a quedar.', [page.getByText(/Va a quedar/).first(), save]);
  await take.tap(save, { settle: 0 });
  await take.clear();
  await take.hold(1200);
  await take.say('Listo: El Ceibo pasó a Interesado y ya tenés la tarea agendada.', [page.getByText('Interesado', { exact: true }).first(), page.getByText(/Próxima tarea/).first()]);

  const tasksNav = page.getByRole('link', { name: /^Tareas/ }).last();
  const hosteria = page.getByRole('link', { name: 'Hostería del Lago' }).first();
  await take.say('La tarea nueva la ves en «Mis tareas», junto con las demás que tenés agendadas.', tasksNav.locator('xpath=ancestor::nav[1]'));
  await take.go(tasksNav, () => hosteria.waitFor());
  await take.say('Ahí está la de El Ceibo.', taskRow(page.getByText('Seguir con la propuesta', { exact: true }).first()));
  await take.say('Otro caso: a Hostería del Lago le escribiste por WhatsApp desde el celular.', taskRow(hosteria));
  await take.go(hosteria, () => register.waitFor());
  await take.tap(register, { region: [page.getByRole('button', { name: 'Llamar' }), register] });
  await step(page, /Cómo fue/).waitFor();
  await take.say('Elegí «WhatsApp» y lo que pasó: «Hablamos».', step(page, /Cómo fue/));
  await take.tap(option(page, 'WhatsApp'));
  await take.tap(option(page, 'Hablamos'), { region: step(page, /Qué pasó/) });
  await take.say('¿Ninguna opción te sirve? Tocá «Elegir…» y marcá el día en el calendario.', step(page, /Cuándo|Seguimiento/));
  await take.tap(option(page, 'Elegir…'));
  const dateField = dialog(page).getByRole('textbox', { name: /Fecha/ });
  // Bring the field up first so the calendar opens below it on screen: scrolling while it is open closes it.
  await dateField.evaluate('(el) => el.scrollIntoView({ block: "start", behavior: "smooth" })');
  await take.hold(700);
  await take.tap(dateField, { region: [step(page, /Cuándo|Seguimiento/), dateField], settle: 900 });
  const day = page.getByRole('button', { name: pickLabel, exact: true });
  await day.waitFor();
  await take.tap(day, { settle: 900 });
  await take.tap(save, { region: [page.getByText(/Va a quedar/).first(), save], settle: 0 });
  await take.clear();
  await take.hold(1200);
  await take.say('Con «Hablamos», un negocio Nuevo pasa a Contactado.', [page.getByText('Contactado', { exact: true }).first(), page.getByText(/Próxima tarea/).first()]);

  const next = page.getByText('Volver a contactar', { exact: true }).first();
  await take.say('Volvé a «Mis tareas» para ver cómo quedó.', tasksNav.locator('xpath=ancestor::nav[1]'));
  await take.go(tasksNav, () => next.waitFor());
  await take.say('Y la tarea que te había agendado el CRM se marcó hecha sola.', [taskRow(page.getByText('Seguir con la propuesta', { exact: true }).first()), taskRow(next)]);
  await take.clear();
  await take.hold(600);
} finally {
  await take.close();
}
