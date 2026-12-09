import { readFile } from 'node:fs/promises';
import { recordTake } from './lib/take.js';

/**
 * Video 13 «La venta», desktop, with two sessions: Sofía (seller) and Martín (admin). Script: guiones/v13.md. Checkpoint 12:
 * `npm run seed -- 12 > seed.json`, export CRM_VIDEO_COOKIE (Sofía's cookie) and CRM_VIDEO_SEED=<that file> (the take reads Martín's
 * cookie from it). El Ceibo is «Interesado» with «Seguir con la propuesta» today; Laura's Hospeda trial waits in «Por vincular».
 * The take switches users by swapping the session cookie in the same browser, the way one person would sign in as the other.
 */
const env = process['env'];
const crmUrl = env.CRM_URL ?? '';
const seed = JSON.parse(await readFile(env.CRM_VIDEO_SEED ?? '', 'utf8')) as { cookie?: string; adminCookie?: string };
if (!seed.cookie || !seed.adminCookie) throw new Error('CRM_VIDEO_SEED must be the output of `npm run seed -- 12`.');
const HERO = 'Casa de Campo El Ceibo';

const take = await recordTake({ video: 'v13', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const nav = page.getByRole('navigation', { name: 'Navegación principal' });
const heading = main.getByRole('heading', { level: 1, name: new RegExp(`^${HERO}`) });

/** Signs the browser in as another demo user and opens «Inicio». */
async function signInAs(cookie: string): Promise<void> {
  await page.context().clearCookies();
  await page.context().addCookies([{ name: 'hospeda_leads_session', value: cookie.split('=')[1] ?? cookie, url: crmUrl }]);
  await page.goto(new URL('/', crmUrl).toString());
}

try {
  await take.start('/', () => main.getByRole('region', { name: 'Para hoy y mañana' }).waitFor());
  const today = main.getByRole('region', { name: 'Para hoy y mañana' }).getByRole('listitem').filter({ hasText: 'Seguir con la propuesta' });
  await take.say('Hoy te toca seguir con El Ceibo. La llamás para ver si se decide.', today);
  await take.go(today.getByRole('link', { name: HERO, exact: true }), () => heading.waitFor());

  const call = main.getByRole('button', { name: 'Llamar', exact: true });
  await take.say('Tocá «Llamar». En la computadora ves el número en grande y lo marcás desde tu celular.', call);
  const callDialog = page.getByRole('dialog', { name: 'Llamar' });
  await take.go(call, () => callDialog.waitFor());
  const next = callDialog.getByRole('button', { name: 'Seguir', exact: true });
  await take.say('Cuando cortes, tocá «Seguir» para registrar cómo te fue.', [callDialog.getByRole('listitem').first(), next]);
  const dialog = page.getByRole('dialog', { name: 'Registrar comunicación' });
  const step = (name: RegExp) => dialog.getByRole('group', { name });
  await take.go(next, () => step(/Qué pasó/).waitFor());
  await take.say('«Llamada» ya viene elegida. Laura dijo que sí: «Vendido».', step(/Qué pasó/));
  await take.tap(step(/Qué pasó/).getByRole('button', { name: 'Vendido', exact: true }));
  await take.say('Con «Vendido» no elegís fecha: queda como Cliente cuando un admin lo confirme.', step(/Seguimiento/));
  const save = dialog.getByRole('button', { name: 'Guardar', exact: true });
  await take.say('Antes de guardar, ves cómo va a quedar y la tarea que te agenda.', [dialog.getByRole('status'), save]);
  await take.clear();
  const status = main.getByRole('button', { name: /^Estado: Vendido · por confirmar/ });
  await take.go(save, () => status.waitFor());
  const history = main.getByRole('region', { name: 'Historia', exact: true });
  await take.say('El Ceibo quedó «Vendido · por confirmar». Te agendó «Preguntarle cómo le va» en 1 semana.', [status, history.getByRole('listitem').filter({ hasText: 'Tarea creada: Preguntarle cómo le va' })]);
  const pendingNotice = main.getByRole('status').filter({ hasText: 'Marcaste este negocio como vendido' });
  await take.say('Ojo: todavía no es Cliente. Desde ahora el estado lo cambia solo un admin.', [status, pendingNotice]);
  const tasks = main.getByRole('region', { name: 'Tareas', exact: true });
  await take.say('Tus otras tareas de El Ceibo siguen pendientes mientras el admin revisa.', tasks);
  await take.clear();

  // Martín, the admin.
  await take.go(() => signInAs(seed.adminCookie ?? ''), () => page.getByRole('heading', { name: /^Hola, Martín/ }).waitFor());
  const adminLink = nav.getByRole('link', { name: /^Administración/ });
  await take.say('Ahora lo ve Martín, el admin, en «Administración».', adminLink);
  const review = main.getByRole('region', { name: /^Para revisar/ });
  await take.go(adminLink, () => review.waitFor());
  const sale = review.getByRole('listitem').filter({ hasText: 'Venta por confirmar' });
  await take.look(review);
  const confirmSale = sale.getByRole('button', { name: 'Confirmar venta', exact: true });
  await take.say('Martín revisa la venta y toca «Confirmar venta».', [sale, confirmSale]);
  const businessPath = await sale.getByRole('link', { name: HERO, exact: true }).getAttribute('href');
  await take.clear();
  await take.tap(confirmSale, { settle: 400 });
  await sale.waitFor({ state: 'hidden' });
  await take.hold(800);
  await take.go(() => page.goto(new URL(businessPath ?? '/', crmUrl).toString()), () => main.getByRole('button', { name: /^Estado: Cliente/ }).waitFor());
  await take.say('El Ceibo pasó a «Cliente». Las tareas de contacto que quedaban se cancelaron solas.', [main.getByRole('button', { name: /^Estado: Cliente/ }), tasks]);

  await take.go(nav.getByRole('link', { name: /^Administración/ }), () => review.waitFor());
  const hospedaLink = main.getByRole('link', { name: /^Clientes de Hospeda/ });
  const toLink = main.getByRole('tab', { name: /^Por vincular/ });
  await take.go(hospedaLink, () => toLink.waitFor());
  const customers = main.getByRole('list', { name: 'Clientes de Hospeda' });
  await take.say('Laura ya publicó su alojamiento en Hospeda y está en la prueba gratis.', [toLink, customers]);
  const panel = main.getByRole('region', { name: HERO });
  await take.go(customers.getByRole('button', { name: new RegExp(`^${HERO}`) }), () => panel.waitFor());
  const which = panel.getByRole('radiogroup', { name: 'Negocio' });
  await take.say('Martín busca el cliente de Laura y elige qué negocio del CRM es.', [panel.getByRole('heading', { name: '¿Qué negocio del CRM es?' }), which]);
  await take.tap(which.getByRole('radio', { name: new RegExp(`^H\\d+ · ${HERO}`) }), { settle: 500 });
  const attribution = panel.getByRole('radiogroup', { name: 'Atribución' });
  const seller = panel.getByRole('combobox', { name: 'Vendedor' });
  await take.say('La venta es de Sofía: «Sí, para un vendedor».', [panel.getByRole('heading', { name: '¿La venta cuenta para un vendedor?' }), attribution, seller]);
  await take.tap(attribution.getByRole('radio', { name: 'Sí, para un vendedor', exact: true }), { settle: 400 });
  // Choosing El Ceibo already picks its responsible seller: «Sofía Medina · responsable».
  await seller.locator('option:checked', { hasText: /^Sofía Medina/ }).waitFor({ state: 'attached' });
  await take.look(seller);
  await take.hold(900);
  const confirmLink = panel.getByRole('button', { name: 'Confirmar vínculo', exact: true });
  await take.say('Tocá «Confirmar vínculo».', confirmLink);
  await take.clear();
  const saved = page.getByText(/^Vínculo guardado/).first();
  await take.tap(confirmLink, { settle: 300 });
  await saved.waitFor();
  // The confirmation is a toast that closes by itself: look at it first, then leave the caption on the tabs, where the customer
  // moved from «Por vincular» to «Vinculados».
  await take.look(saved);
  await take.hold(1200);
  await take.say('Ojo: sin este vínculo no se genera ninguna ganancia.', main.getByRole('tablist'));
  await take.clear();

  // Back to Sofía.
  const notices = main.getByRole('region', { name: 'Avisos' });
  const confirmed = notices.getByRole('listitem').filter({ hasText: `El admin confirmó la venta de ${HERO}` });
  await take.go(() => signInAs(seed.cookie ?? ''), () => confirmed.waitFor());
  await take.say('Sofía se entera en «Inicio», en «Avisos».', confirmed);
  await take.say('La venta ya cuenta en tus números. La ganancia llega con los pagos de Laura.', notices);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
