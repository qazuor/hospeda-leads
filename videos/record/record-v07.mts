import { recordTake } from './lib/take.js';

/**
 * Video 7 «Mandar mensajes desde el CRM y la Bandeja», desktop. Script: guiones/v07.md. Checkpoint 6 (`npm run seed -- 6`). The CRM
 * server must run with demo/brevo-mock.mjs preloaded (README) so «Enviar email» is accepted without leaving the machine.
 */
const take = await recordTake({ video: 'v07', device: 'desktop' });
const { page } = take;
const heading = page.getByRole('heading', { name: /^Casa de Campo El Ceibo/ });
const status = page.getByRole('button', { name: /^Estado: Nuevo/ });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const history = page.getByRole('region', { name: 'Historia', exact: true });
const wa = page.getByRole('dialog', { name: 'Preparar WhatsApp' });
const picker = page.getByRole('dialog', { name: 'Agregar material de venta' });
const toast = (text: RegExp) => page.getByRole('region', { name: /^Notifications/ }).getByRole('listitem').filter({ hasText: text });

/** Closes the WhatsApp tab the CRM opened (its wa.me load is blocked by the take); the capture stays on the CRM tab. */
const closeOtherTabs = async (): Promise<void> => { for (const tab of page.context().pages()) if (tab !== page) await tab.close().catch(() => undefined); };

/** Adds the demo presentation from «Agregar material de venta» inside a composer in edit mode. */
async function addPresentation(dialog: typeof wa, caption: string): Promise<void> {
  await take.go(dialog.getByRole('button', { name: 'Agregar material de venta' }), () => picker.waitFor());
  const item = picker.getByRole('listitem').filter({ hasText: 'Presentación corta · Alojamientos' });
  await take.say(caption, item);
  await take.clear();
  await take.go(item.getByRole('button', { name: 'Agregar', exact: true }), () => dialog.getByRole('list', { name: 'Material incluido' }).waitFor());
}

try {
  // The seeded id changes on every seed: open the business from the list before the capture starts.
  await take.start('/accounts', async () => { await page.getByRole('link', { name: 'Casa de Campo El Ceibo' }).first().click(); await heading.waitFor(); });
  await take.say('Desde la ficha le escribís a un negocio con un modelo listo y el material que haga falta.', null);
  await take.say('Tocá el canal. Acá, «WhatsApp».', [button('WhatsApp'), button('Agregar email')]);
  await take.go(button('WhatsApp'), () => wa.waitFor());

  const destination = wa.getByRole('region', { name: 'Destino del mensaje' });
  await take.say('Elegí a quién le escribís. Tocá «Cambiar» y elegí a Laura.', destination);
  await take.tap(destination.getByRole('button', { name: 'Cambiar' }), { settle: 500 });
  const recipient = wa.getByRole('combobox', { name: 'Destinatario' });
  await take.tap(recipient, { settle: 300 });
  await recipient.selectOption({ label: 'Laura Benítez · Principal' });
  await take.hold(800);

  const template = wa.getByRole('button', { name: /^Verificación del negocio · WhatsApp/ });
  await take.say('Elegí un mensaje modelo. Se arma con los datos del negocio.', [wa.getByRole('heading', { name: 'Elegí un mensaje modelo' }), template]);
  await take.say('Ojo: con el negocio en «Nuevo», el único modelo es «Verificación del negocio».', template);
  const review = wa.getByRole('heading', { name: 'Revisá el contenido final' });
  await take.go(template, () => review.waitFor());
  const edit = wa.getByRole('button', { name: 'Editar', exact: true });
  await take.say('Revisá el texto. Para cambiarlo o sumar material, tocá «Editar».', [review, edit]);
  await take.go(edit, () => wa.getByRole('heading', { name: 'Personalizá el mensaje' }).waitFor());
  await take.say('Acá cambiás lo que quieras antes de mandarlo.', wa.getByRole('textbox', { name: 'Mensaje final' }));

  const materialHeading = wa.getByRole('heading', { name: 'Material de venta' });
  await take.say('Para sumar material, tocá «Agregar material de venta».', [materialHeading, wa.getByRole('button', { name: 'Agregar material de venta' })]);
  await addPresentation(wa, 'Elegí la presentación. Cada material lleva su propio enlace para este negocio.');
  await take.say('El material quedó en el mensaje.', [materialHeading, wa.getByRole('list', { name: 'Material incluido' })]);

  const open = wa.getByRole('button', { name: /^Abrir WhatsApp con Laura Benítez/ });
  await take.say('El botón final dice a quién le escribís. Fijate que sea la persona correcta.', open);
  await take.say('El CRM abre WhatsApp con el texto listo. El que lo envía sos vos.', open);
  await take.clear();
  const opened = toast(/WhatsApp abierto para Laura Benítez/);
  await take.go(open, () => opened.waitFor());
  await take.look(opened);
  await take.hold(2200);
  await closeOtherTabs();
  // Back from the WhatsApp tab: the CRM refreshes what it shows when its tab is visible again.
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))");
  const attempt = history.getByRole('listitem').filter({ hasText: 'WhatsApp abierto · envío no confirmado' });
  await attempt.waitFor();

  await take.say('Ojo: abrir WhatsApp no cuenta como contacto. El Ceibo sigue en «Nuevo».', [heading, status]);
  await take.say('El mensaje queda en «WhatsApp abierto · envío no confirmado» hasta que el script vea el envío.', attempt);
  await take.say('Cuando hablen, anotás qué pasó con «Registrar comunicación».', button('Registrar comunicación'));

  const inboxLink = page.getByRole('link', { name: /^Bandeja/ }).first();
  await take.say('Ahora, la «Bandeja»: ahí te escriben los negocios.', inboxLink);
  await take.go(inboxLink, () => page.getByRole('heading', { name: 'Bandeja', level: 1 }).waitFor());
  const main = page.locator('main');
  const filters = main.getByRole('group', { name: 'Filtro' });
  const row = main.getByRole('button', { name: /^Cabañas Brisa del Palmar/ });
  await take.say('Una fila por negocio, lo más nuevo arriba. «Sin leer» junta los que esperan respuesta.', [filters, row]);
  await take.tap(filters.getByRole('button', { name: /^Sin leer/ }), { settle: 1000 });
  await take.say('Brisa del Palmar te pidió los precios por email.', row);
  const thread = main.getByRole('heading', { name: /^Cabañas Brisa del Palmar/, level: 2 });
  await take.go(row, () => thread.waitFor());
  await take.say('Acá ves la conversación con el negocio, de todos sus canales.', [thread, main.getByRole('article').first()]);

  const replyEmail = main.getByRole('button', { name: 'Email', exact: true }).last();
  await take.say('Para contestar, elegí el canal en «Responder por». Acá, «Email».', [main.getByText('Responder por', { exact: true }), replyEmail]);
  const mail = page.getByRole('dialog', { name: 'Preparar email' });
  await take.go(replyEmail, () => mail.waitFor());
  const info = mail.getByRole('button', { name: /^Envío de la información · Alojamientos · Email/ });
  await take.say('Elegí el modelo «Envío de la información · Alojamientos · Email».', info);
  const mailReview = mail.getByRole('heading', { name: 'Revisá el contenido final' });
  await take.go(info, () => mailReview.waitFor());
  const mailEdit = mail.getByRole('button', { name: 'Editar', exact: true });
  await take.say('Ojo: el modelo nombra la presentación, pero no la trae. Tocá «Editar» y sumala.', [mailReview, mailEdit]);
  await take.go(mailEdit, () => mail.getByRole('heading', { name: 'Material de venta' }).waitFor());
  await addPresentation(mail, 'Agregá la misma presentación. El enlace va al final del texto.');
  await take.look([mail.getByRole('heading', { name: 'Material de venta' }), mail.getByRole('list', { name: 'Material incluido' })]);
  await take.hold(1500);

  const send = mail.getByRole('button', { name: /^Enviar email a / });
  await take.say('Recién al tocar «Enviar email» sale el correo.', send);
  await take.clear();
  const sent = toast(/Email enviado a /);
  await take.go(send, () => sent.waitFor());
  await take.look(sent);
  await take.hold(2600);

  const side = main.getByRole('complementary', { name: 'Negocio' });
  await take.say('Ojo: contestar no anota el resultado. Si algo cambió, usá «Registrar comunicación».', [side.getByRole('button', { name: 'Registrar comunicación' }), side.getByRole('button', { name: 'Nueva tarea' })]);
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
