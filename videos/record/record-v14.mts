import { recordTake } from './lib/take.js';

/**
 * Video 14 «Material y "Para tus redes"», desktop. Script: guiones/v14.md. Checkpoint 13 (`npm run seed -- 13`, with CRM_VIDEO_R2_DIR):
 * El Ceibo «Cliente», Laura with an email, and three materials. The CRM runs with fake R2_* settings pointing at demo/r2-stub.mjs,
 * so files preview and download, and with PUBLIC_APP_URL set to the production address, so the link in the email reads like the real one.
 * The email goes to the Brevo mock (demo/brevo-mock.mjs): nothing leaves the machine.
 */
const take = await recordTake({ video: 'v14', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const nav = page.getByRole('navigation', { name: 'Navegación principal' });
const GUIDE = 'Cómo completar tu ficha';
const card = (title: string) => main.getByRole('article', { name: title, exact: true });

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  const materialLink = nav.getByRole('link', { name: 'Material', exact: true });
  await take.say('En «Material» está lo que le podés mandar a un negocio: presentaciones, precios y ejemplos.', materialLink);
  await take.go(materialLink, () => card(GUIDE).waitFor());
  const filters = main.getByRole('search', { name: 'Filtros de material' });
  const search = filters.getByRole('searchbox', { name: 'Buscar material' });
  await take.say('Buscá por título o filtrá por vertical y categoría.', filters);
  await take.type(search, 'ficha');
  await card('Guion de llamada · Alojamientos').waitFor({ state: 'hidden' });
  const guide = card(GUIDE);
  await take.say('Laura está armando su ficha en Hospeda. Este material la ayuda.', guide);

  const previewButton = guide.getByRole('button', { name: `Vista previa de «${GUIDE}»` });
  await take.say('Tocá el título para verlo antes de mandarlo.', previewButton);
  const preview = page.getByRole('dialog', { name: GUIDE });
  await take.go(previewButton, () => preview.waitFor());
  await take.look(preview);
  await take.hold(2200);
  await take.go(preview.getByRole('button', { name: 'Cerrar' }).first(), () => preview.waitFor({ state: 'hidden' }));

  const send = guide.getByRole('button', { name: `Mandar «${GUIDE}»` });
  await take.say('Con «Mandar» elegís el canal. Acá, «Email».', send);
  const channels = page.getByRole('menu', { name: `Mandar «${GUIDE}»` });
  await take.tap(send, { settle: 500 });
  const pick = page.getByRole('dialog', { name: 'Mandar material' });
  await take.go(channels.getByRole('menuitem', { name: 'Email', exact: true }), () => pick.waitFor());
  const business = pick.getByRole('group', { name: 'Negocio' });
  await take.say('Elegí el negocio y tocá «Seguir».', business);
  await take.type(business.getByRole('textbox', { name: 'Buscar negocio' }), 'Ceibo');
  await take.tap(pick.getByRole('option', { name: /^Casa de Campo El Ceibo/ }), { settle: 500 });
  const compose = page.getByRole('dialog', { name: 'Preparar email' });
  await take.go(pick.getByRole('button', { name: 'Seguir', exact: true }), () => compose.getByRole('textbox', { name: 'Asunto final' }).waitFor());

  const materialBlock = compose.getByRole('list', { name: 'Material incluido' });
  await materialBlock.scrollIntoViewIfNeeded();
  await take.say('El material ya viene en el mensaje, con su enlace propio para este negocio.', [compose.getByRole('heading', { name: 'Material de venta' }), materialBlock, compose.getByRole('textbox', { name: 'Mensaje final' })]);
  const subject = compose.getByRole('textbox', { name: 'Asunto final' });
  await subject.scrollIntoViewIfNeeded();
  await take.say('Revisá el texto y el destinatario. Escribí el asunto.', [compose.getByText('Email para Laura Benítez'), subject]);
  await take.type(subject, 'Guía para completar tu ficha');
  const review = compose.getByRole('button', { name: 'Guardar y revisar', exact: true });
  const sendEmail = compose.getByRole('button', { name: /^Enviar email a / });
  await take.go(review, () => compose.getByRole('heading', { name: 'Revisá el contenido final' }).waitFor());
  await take.say('Recién al tocar «Enviar email» sale el correo.', sendEmail);
  await take.clear();
  const sent = page.getByText(/^Email enviado a /).first();
  await take.tap(sendEmail, { settle: 300 });
  await sent.waitFor();
  // The confirmation is a toast: with the pointer on it, it stays open while both captions are read.
  await sent.hover();
  await take.say('El envío quedó en la historia de El Ceibo.', sent);
  await take.say('Ojo: mandar material no anota el resultado. Si hablaron, usá «Registrar comunicación».', sent);
  await take.clear();
  // Off the toast, it closes by itself before the next caption.
  await page.mouse.move(700, 300);
  await search.fill('');
  const internal = card('Guion de llamada · Alojamientos');
  await internal.waitFor();
  await sent.waitFor({ state: 'hidden', timeout: 15000 });
  await take.say('El material de «Uso interno» es solo para el equipo: se ve, pero no se manda.', internal);
  const social = main.getByRole('heading', { name: 'Para tus redes · Solo para vos', exact: true });
  await social.scrollIntoViewIfNeeded();
  const piece = card('Nació la nueva forma de viajar');
  await take.say('Más abajo está «Para tus redes»: piezas para publicar en tus propias redes.', [social, piece]);
  const download = piece.getByRole('link', { name: 'Descargar', exact: true });
  await take.say('Tocá «Descargar» y publicalo donde quieras.', download);
  const saved = page.waitForEvent('download');
  await take.tap(download, { settle: 600 });
  await saved;
  await take.say('Ojo: este material no se manda a los negocios. Es para vos.', piece);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
