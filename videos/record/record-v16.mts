import { recordTake } from './lib/take.js';

/**
 * Video 16 «Configuración y problemas comunes», desktop. Script: guiones/v16.md. Checkpoint 15 (`npm run seed -- 15`): El Ceibo
 * «Cliente», La Casa de los Lapachos «No contactar», and the take's simulated script installed and connected. Nothing is saved: the
 * notice switch and the theme go back to how they were, the business data dialog closes without saving, and the failed registration
 * is a cut network (only the save request is aborted, so nothing reaches the CRM).
 */
const take = await recordTake({ video: 'v16', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const nav = page.getByRole('navigation', { name: 'Navegación principal' });
const row = (name: string) => main.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
const heading = (name: string) => main.getByRole('heading', { level: 1, name: new RegExp(`^${name}`) });
const LAPACHOS = 'La Casa de los Lapachos';
const CEIBO = 'Casa de Campo El Ceibo';

/** Back to «Mis negocios» and into a business, the way the seller moves between them. */
async function openBusiness(name: string): Promise<void> {
  const list = main.getByRole('region', { name: 'Negocios' });
  if (!(await list.isVisible())) await take.go(main.getByRole('link', { name: 'Mis negocios', exact: true }).first(), () => list.waitFor());
  await page.waitForTimeout(800);
  if (!(await row(name).isVisible())) await take.tap(main.getByRole('group', { name: 'Filtrar por' }).getByRole('button', { name: /^Todos/ }), { settle: 1200 });
  await row(name).waitFor();
  await take.go(row(name).getByRole('link', { name, exact: true }), () => heading(name).waitFor());
}

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  const settingsLink = nav.getByRole('link', { name: 'Configuración', exact: true });
  await take.say('En «Configuración» cambiás tus datos, tus avisos y cómo se ve el CRM.', settingsLink);
  const myData = main.getByRole('region', { name: 'Mis datos' });
  await take.go(settingsLink, () => myData.waitFor());
  await take.say('En «Mis datos» cambiás tu nombre y tu teléfono. El mail de Hospeda no se cambia.', myData.getByRole('group'));
  await take.say('Con «Cambiar contraseña» elegís una nueva.', myData.getByRole('link', { name: 'Cambiar contraseña' }));

  const whatsapp = main.getByRole('region', { name: 'WhatsApp' });
  await whatsapp.scrollIntoViewIfNeeded();
  await take.say('En «WhatsApp» ves si el script está instalado y al día. «Probar conexión» lo revisa.', whatsapp);
  await take.tap(whatsapp.getByRole('button', { name: 'Probar conexión' }), { settle: 1200 });
  await whatsapp.getByText(/^Script instalado y conectado/).waitFor();
  await take.look(whatsapp.getByRole('status'));
  await take.hold(1200);

  const notices = main.getByRole('region', { name: 'Avisos' });
  await notices.scrollIntoViewIfNeeded();
  await take.say('En «Avisos» elegís de qué querés enterarte. Cada aviso tiene su interruptor.', notices.getByRole('table'));
  const toggle = notices.getByRole('switch', { name: 'Tenés tareas para hoy' });
  await take.tap(toggle, { settle: 900 });
  await take.tap(toggle, { settle: 900 });
  const theme = main.getByRole('region', { name: 'Tema' });
  await theme.scrollIntoViewIfNeeded();
  await take.say('Y en «Tema», claro, «Oscuro» o el del sistema.', theme);
  await take.tap(theme.getByRole('button', { name: 'Oscuro', exact: true }), { settle: 1500 });
  await take.tap(theme.getByRole('button', { name: 'Claro', exact: true }), { settle: 1200 });
  await page.evaluate(() => window.scrollTo({ top: 0 }));
  await take.say('Ahora, los problemas más comunes y cómo salir de cada uno.', main);
  await take.clear();

  // A button that is off: the pointer on it says why.
  await take.go(nav.getByRole('link', { name: 'Mis negocios', exact: true }), () => main.getByRole('region', { name: 'Negocios' }).waitFor());
  await openBusiness(LAPACHOS);
  const lapachosWhatsapp = main.getByRole('button', { name: 'WhatsApp', exact: true });
  await take.say('¿Un botón apagado? Pasá el mouse por encima: te dice por qué.', lapachosWhatsapp);
  await take.clear();
  await lapachosWhatsapp.hover({ force: true });
  const tip = page.getByRole('tooltip');
  await tip.waitFor();
  await take.say('Acá es «No contactar»: no se le escribe ni se registra. Solo un admin quita la marca.', [tip, main.getByText('No contactar', { exact: true }), main.getByRole('status').filter({ hasText: /^Pidió que no lo contactemos/ })]);
  await take.clear();
  await page.mouse.move(700, 600);

  // A missing detail: on your own business, the button offers to fill it in.
  await openBusiness(CEIBO);
  const addInstagram = main.getByRole('button', { name: 'Agregar Instagram', exact: true });
  await take.say('¿Falta un dato? Si el negocio es tuyo, el botón te ofrece cargarlo.', addInstagram);
  const data = page.getByRole('dialog', { name: 'Datos del negocio' });
  const instagram = data.getByRole('textbox', { name: 'Instagram', exact: true });
  await take.go(addInstagram, () => instagram.waitFor());
  await instagram.scrollIntoViewIfNeeded();
  await take.say('Se abre «Datos del negocio» en ese campo. Guardás y el botón vuelve a ser el canal.', instagram);
  await take.go(data.getByRole('button', { name: 'Cancelar', exact: true }), () => data.waitFor({ state: 'hidden' }));

  // A save that fails: the network is cut only for the save request, so nothing is registered.
  await page.route('**/_api/business/communication', (route) => (route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue()));
  const register = main.getByRole('button', { name: 'Registrar comunicación', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Registrar comunicación' });
  const option = (name: string) => dialog.getByRole('button', { name, exact: true });
  await take.go(register, () => dialog.getByRole('group', { name: /Cómo fue/ }).waitFor());
  await take.tap(option('Llamada'));
  await take.tap(option('No atendió'));
  await take.type(dialog.getByRole('textbox', { name: 'Nota (opcional)' }), 'Llamé al fijo, no atendió nadie.');
  await take.tap(dialog.getByRole('button', { name: 'Guardar', exact: true }), { settle: 1200 });
  const failure = dialog.getByRole('alert');
  await failure.waitFor();
  await take.say('¿Falló al guardar? Lo que escribiste queda en pantalla. Revisá la conexión y tocá «Reintentar».', [failure, dialog.getByRole('button', { name: 'Reintentar', exact: true })]);
  await take.clear();
  await take.go(dialog.getByRole('button', { name: 'Cancelar', exact: true }), () => dialog.waitFor({ state: 'hidden' }));
  await page.unroute('**/_api/business/communication');
  const history = main.getByRole('region', { name: 'Historia', exact: true });
  await take.say('Ojo: si el CRM no sabe si se guardó, mirá la «Historia» antes de repetir. Así no queda doble.', history);

  const status = main.getByRole('button', { name: /^Estado: Cliente/ });
  await status.scrollIntoViewIfNeeded();
  await take.tap(status, { settle: 700 });
  const statusMenu = page.getByRole('menu', { name: /^Estado: Cliente/ });
  await take.say('¿El estado quedó mal? Tocalo en la ficha y corregilo. Ojo: en «Cliente», solo un admin.', [statusMenu.getByText('Solo un admin puede cambiarlo'), statusMenu]);
  await take.clear();
  await page.keyboard.press('Escape');
  await statusMenu.waitFor({ state: 'hidden' });

  const list = main.getByRole('region', { name: 'Negocios' });
  await take.go(main.getByRole('link', { name: 'Mis negocios', exact: true }).first(), () => list.waitFor());
  const add = page.getByRole('link', { name: /Agregar negocio/ }).filter({ visible: true }).first();
  await take.say('¿Un negocio de otra persona? Pedilo desde «Agregar negocio» con «Pedir que me lo pasen».', add);
  await take.clear();

  // The WhatsApp panel does not show up: the script page says what this browser has.
  const me = page.getByRole('button', { name: /^Sofía Medina/ });
  await take.tap(me, { settle: 500 });
  const browserCard = main.getByRole('region', { name: 'En este navegador' });
  await take.go(page.getByRole('menuitem', { name: 'Script de WhatsApp' }), () => browserCard.waitFor());
  await take.say('¿El panel de WhatsApp no aparece? En «Script de WhatsApp» mirá «En este navegador».', browserCard);

  const helpLink = nav.getByRole('link', { name: 'Ayuda', exact: true });
  const search = main.getByRole('searchbox', { name: '¿Qué necesitás hacer?' });
  await take.go(helpLink, () => search.waitFor());
  await take.say('Y para todo lo demás, «Ayuda»: buscá con tus palabras.', main.getByRole('region', { name: 'Buscador de ayuda' }));
  await take.type(search, 'no atendió');
  await take.hold(1200);
  await take.look(main.getByRole('region', { name: 'Resultados de ayuda' }));
  await take.hold(2500);
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
