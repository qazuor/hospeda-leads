import { recordTake } from './lib/take.js';

/**
 * Video 12 «Los estados del negocio», desktop. Script: guiones/v12.md. Checkpoint 11 (`npm run seed -- 11`): Las Glicinas said no
 * three months ago and its «Retomar» is due today; La Casa de los Lapachos and Posada Río Uruguay «Contactado», Refugio del Puerto «Nuevo».
 */
const take = await recordTake({ video: 'v12', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const row = (name: string) => main.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
const heading = (name: string) => main.getByRole('heading', { level: 1, name: new RegExp(`^${name}`) });
const moreActions = main.getByRole('button', { name: 'Más acciones', exact: true });
const menu = page.getByRole('menu', { name: 'Más acciones' });

/** Back to «Mis negocios» and into another business, the way the seller moves between them. */
async function openBusiness(name: string): Promise<void> {
  await take.go(main.getByRole('link', { name: 'Mis negocios', exact: true }).first(), () => main.getByRole('region', { name: 'Negocios' }).waitFor());
  // The list keeps the last quick filter («Para retomar»): back to «Todos» when the business is not in it.
  await page.waitForTimeout(800);
  if (!(await row(name).isVisible())) await take.tap(main.getByRole('group', { name: 'Filtrar por' }).getByRole('button', { name: /^Todos/ }), { settle: 1200 });
  await row(name).waitFor();
  await take.go(row(name).getByRole('link', { name, exact: true }), () => heading(name).waitFor());
}

/** Opens «Más acciones» and one of its options; returns the dialog it opens. */
async function moreAction(option: string): Promise<ReturnType<typeof page.getByRole>> {
  await take.tap(moreActions, { settle: 500 });
  const dialog = page.getByRole('dialog', { name: option });
  await take.go(menu.getByRole('menuitem', { name: option, exact: true }), () => dialog.waitFor());
  return dialog;
}

try {
  await take.start('/accounts', () => row('Complejo Las Glicinas').waitFor());
  const table = main.getByRole('region', { name: 'Negocios' });
  await take.say('El estado dice en qué punto está cada negocio. Cambia solo cuando registrás una comunicación.', table);
  await take.say('Nuevo: todavía no hablaron. Contactado: ya hablaron. Interesado: quiere saber más.', [row('Refugio del Puerto'), row('Posada Río Uruguay'), row('Casa de Campo El Ceibo')]);
  await take.say('Vendido · por confirmar, En prueba y Cliente los vas a ver en el video de la venta.', table);
  const retake = main.getByRole('group', { name: 'Filtrar por' }).getByRole('button', { name: /^Para retomar/ });
  await take.say('No le interesa: dijo que no. Pero puede tener fecha para retomar.', retake);
  await take.tap(retake, { settle: 1200 });

  const glicinas = row('Complejo Las Glicinas');
  await take.say('Las Glicinas dijo que no hace 3 meses. Hoy llegó el día de volver a hablarle.', glicinas);
  await take.go(glicinas.getByRole('link', { name: 'Complejo Las Glicinas', exact: true }), () => heading('Complejo Las Glicinas').waitFor());
  const history = main.getByRole('region', { name: 'Historia', exact: true });
  await take.say('En «Historia» ves cuándo dijo que no y para cuándo quedó.', [history.getByRole('listitem').filter({ hasText: 'No le interesa' }), history.getByRole('listitem').filter({ hasText: 'Tarea creada: Retomar' })]);
  const register = main.getByRole('button', { name: 'Registrar comunicación', exact: true });
  await take.say('Hoy la llamaste y ahora sí quiere saber más. Registralo.', register);
  const dialog = page.getByLabel('Registrar comunicación');
  const option = (name: string) => dialog.getByRole('button', { name, exact: true });
  await take.go(register, () => dialog.getByRole('group', { name: /Cómo fue/ }).waitFor());
  await take.say('«Llamada», «Le interesa» y elegí cuándo seguir. Acá, «En 1 semana».', dialog.getByRole('group', { name: /Cómo fue/ }));
  await take.clear();
  await take.tap(option('Llamada'));
  await take.tap(option('Le interesa'));
  await take.tap(option('En 1 semana'));
  const status = main.getByRole('button', { name: /^Estado: Interesado/ });
  await take.go(dialog.getByRole('button', { name: 'Guardar', exact: true }), () => status.waitFor());
  await take.say('Las Glicinas volvió a «Interesado». La tarea «Retomar» se cerró sola.', [status, main.getByText(/^Próxima tarea/).first()]);
  await take.tap(status, { settle: 600 });
  const statusMenu = page.getByRole('menu', { name: /^Estado: Interesado/ });
  await take.say('Si el estado quedó mal, tocalo y corregilo. Es solo para errores.', statusMenu);
  await page.keyboard.press('Escape');
  await statusMenu.waitFor({ state: 'hidden' });
  await take.say('Ojo: hay marcas que no son estados. Están en «Más acciones».', moreActions);

  await openBusiness('La Casa de los Lapachos');
  await take.say('La Casa de los Lapachos pidió que no la contacten más.', heading('La Casa de los Lapachos'));
  const dnc = await moreAction('Pidió no ser contactado');
  const said = dnc.getByRole('textbox', { name: '¿Qué dijo?' });
  await take.say('Tocá «Pidió no ser contactado» y contá qué dijo.', dnc);
  await take.type(said, 'No quiere recibir más mensajes');
  const mark = dnc.getByRole('button', { name: 'Marcar No contactar', exact: true });
  await take.say('Confirmá con «Marcar No contactar».', mark);
  await take.clear();
  await take.go(mark, () => dnc.waitFor({ state: 'hidden' }));
  await take.hold(800);
  await take.say('Los canales quedan apagados. Ojo: solo un admin puede quitar esta marca.', [heading('La Casa de los Lapachos'), main.getByRole('button', { name: 'Registrar comunicación', exact: true })]);

  await openBusiness('Refugio del Puerto');
  await take.say('Refugio del Puerto no existe más: donde estaba, hay otro local.', heading('Refugio del Puerto'));
  const gone = await moreAction('Avisar que no existe');
  await take.say('Tocá «Avisar que no existe» y contá qué viste.', gone);
  await take.type(gone.getByRole('textbox', { name: '¿Qué viste? (opcional)' }), 'Cerró, ahora hay una farmacia');
  const notify = gone.getByRole('button', { name: 'Avisar', exact: true });
  await take.say('Avisar no borra nada: el admin revisa y decide.', notify);
  await take.clear();
  const notice = main.getByText(/^Avisaste que este negocio no existe/);
  await take.go(notify, () => notice.waitFor());
  await take.say('Queda el aviso en la ficha hasta que el admin lo revise.', notice);

  await openBusiness('Posada Río Uruguay');
  await take.say('Posada Río Uruguay pide hablar con alguien de Hospeda. Derivalo al admin.', heading('Posada Río Uruguay'));
  const refer = await moreAction('Derivar al admin');
  const help = refer.getByRole('radio', { name: /^Pedir ayuda al admin/ });
  await take.say('Con «Pedir ayuda al admin», el negocio sigue siendo tuyo y la venta también.', help.locator('xpath=..'));
  await take.tap(help, { settle: 500 });
  await take.say('Ojo: con «Pasárselo al admin» sale de tu lista y la venta es del admin.', refer.getByRole('radio', { name: /^Pasárselo al admin/ }).locator('xpath=..'));
  const reason = refer.getByRole('textbox', { name: 'Motivo (opcional)' });
  const confirm = refer.getByRole('button', { name: /^(Derivar|Pedir ayuda al admin)$/ });
  await take.say('Contá el motivo y confirmá.', [reason, confirm]);
  await take.type(reason, 'Pide hablar con alguien de Hospeda');
  await take.clear();
  const helpMark = main.getByText('Ayuda del admin', { exact: true }).first();
  await take.go(confirm, () => helpMark.waitFor());
  await take.say('La ficha muestra «Ayuda del admin». Seguís a cargo.', [heading('Posada Río Uruguay'), helpMark]);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
