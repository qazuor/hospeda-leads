import { recordTake } from './lib/take.js';

/**
 * Video 6 «Guardar lo que se dijo y anotar qué pasó», desktop. Script: guiones/v06.md. Checkpoint 5 is checkpoint 4 plus a
 * personal view this video never shows, so it records on `npm run seed -- 4`. Nothing is saved: the dialog is cancelled.
 */
const take = await recordTake({ video: 'v06', device: 'desktop' });
const { page } = take;
const heading = page.getByRole('heading', { name: /^Casa de Campo El Ceibo/ });
const status = page.getByRole('button', { name: /^Estado: Nuevo/ });
const button = (name: string) => page.getByRole('button', { name, exact: true });
const history = page.getByRole('region', { name: 'Historia', exact: true });
const dialog = page.getByRole('dialog', { name: 'Registrar comunicación' });
const step = (name: RegExp) => dialog.getByRole('group', { name });

try {
  // The seeded id changes on every seed: open the business from the list before the capture starts.
  await take.start('/accounts', async () => { await page.getByRole('link', { name: 'Casa de Campo El Ceibo' }).first().click(); await heading.waitFor(); });
  await take.say('Cada vez que hablás con un negocio quedan dos cosas: lo que se dijo y qué pasó.', null);
  await take.say('Lo que se dijo son los mensajes. Quedan en «Historia» y en la «Bandeja».', history);
  await take.say('En la computadora, el script de WhatsApp guarda los mensajes del chat. Lo ves en el video 9.', history);
  await take.say('Ojo: guardar los mensajes no cambia el estado ni te agenda nada.', [heading, status]);

  await take.say('Qué pasó lo anotás con «Registrar comunicación». Es lo único que mueve el estado.', button('Registrar comunicación'));
  await take.go(button('Registrar comunicación'), () => dialog.waitFor());
  await take.say('Son tres preguntas: ¿cómo fue?, ¿qué pasó? y cuándo seguís.', [step(/¿Cómo fue\?/), step(/¿Qué pasó\?/)]);
  await take.say('Según lo que elijas, el estado cambia y el CRM te agenda la próxima tarea.', step(/¿Qué pasó\?/));
  const cancel = dialog.getByRole('button', { name: 'Cancelar', exact: true });
  await take.say('Hoy no hablaste con El Ceibo, así que no registrás nada.', cancel);
  await take.go(cancel, () => dialog.waitFor({ state: 'hidden' }));

  await take.say('Una llamada, una visita o un WhatsApp desde el celular no los ve ningún script.', [button('WhatsApp'), button('Llamar')]);
  await take.say('Esos se registran siempre a mano, apenas terminás. Lo ves en el video 10.', button('Registrar comunicación'));
  await take.say('Ojo: registrá el resultado una vez por conversación. Si lo cargás dos veces, queda repetido.', history);
  await take.say('Abrir WhatsApp o guardar un borrador tampoco cuenta como contacto.', button('WhatsApp'));
  await take.say('Mientras no registres, el negocio sigue igual. Acá, El Ceibo sigue en «Nuevo».', [heading, status]);
  await take.clear();
  await take.hold(1200);
} finally {
  await take.close();
}
