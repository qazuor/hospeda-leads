import { recordTake } from './lib/take.js';

/**
 * Video 15 «Ganancias y Mis estadísticas», desktop. Script: guiones/v15.md. Checkpoint 14 (`npm run seed -- 14`): Laura's first two
 * Hospeda payments (the month before last and last month) and a payout from Martín. The CRM must run with HOSPEDA_EARNINGS_START_DATE
 * set (and the seed too), or «Mis ganancias» shows that real earnings are not on yet. The take only looks: nothing changes.
 */
const take = await recordTake({ video: 'v15', device: 'desktop' });
const { page } = take;
const main = page.locator('main');
const nav = page.getByRole('navigation', { name: 'Navegación principal' });
const card = (heading: string | RegExp) => main.getByRole('article').filter({ has: page.getByRole('heading', { name: heading }) });

try {
  await take.start('/', () => page.getByRole('heading', { name: /^Hola,/ }).waitFor());
  const earningsLink = nav.getByRole('link', { name: 'Ganancias', exact: true });
  await take.say('En «Ganancias» ves lo que cobrás por tus ventas.', earningsLink);
  const tabs = main.getByRole('navigation', { name: 'Ganancias' });
  await take.go(earningsLink, () => tabs.waitFor());
  await take.say('Tiene tres pestañas: «Mis ganancias», «Simulador» y «Cómo funciona».', tabs);
  const summary = main.getByRole('region', { name: 'Resumen' });
  await take.go(tabs.getByRole('link', { name: 'Mis ganancias', exact: true }), () => summary.waitFor());

  await take.say('«Mis ganancias» se calcula con los pagos reales de cada cliente, mes por mes.', summary);
  await take.say('«Saldo a cobrar» te dice cuánto ganaste, cuánto cobraste y cuánto falta.', summary.getByRole('article').filter({ hasText: 'Saldo a cobrar' }));
  // Month cards go newest first: the last one is the month of Laura's first payment.
  const months = main.getByRole('article').filter({ has: page.getByRole('table', { name: /^Ganancias de / }) });
  const first = months.last();
  const second = months.first();
  const firstRow = first.getByRole('row').filter({ hasText: 'Venta inicial · pago 1' });
  const secondRow = second.getByRole('row').filter({ hasText: 'Venta inicial · pago 2' });
  await first.scrollIntoViewIfNeeded();
  await take.say('Este es el mes del primer pago de Laura: «Venta inicial · pago 1».', first);
  await take.say('Y el mes siguiente, con su segundo pago: «Venta inicial · pago 2».', second);
  await take.say('Ojo: la prueba gratis no genera ganancia. Todo arranca con el primer pago.', [firstRow, secondRow]);
  await take.say('Y sin el vínculo que confirmó el admin, no aparece nada.', [firstRow.getByRole('cell').nth(1), secondRow.getByRole('cell').nth(1)]);
  const payouts = card('Pagos recibidos');
  await payouts.scrollIntoViewIfNeeded();
  await take.say('En «Pagos recibidos» ves lo que ya te pagaron.', payouts);
  const bonus = card('Bono por cantidad');
  await take.say('«Bono por cantidad» muestra cómo vas con los clientes de cada mes de alta.', bonus.getByRole('list'));
  await take.say('Cada cliente cuenta una vez, en el mes de su primer pago, aunque después deje de pagar.', bonus.getByText(/^Cada cliente cuenta/));

  const simulatorTab = tabs.getByRole('link', { name: 'Simulador', exact: true });
  await tabs.scrollIntoViewIfNeeded();
  await take.say('¿Querés estimar cuánto podés ganar? Usá el «Simulador».', simulatorTab);
  const examples = card('Ejemplos');
  await take.go(simulatorTab, () => examples.waitFor());
  await take.say('Probá con un ejemplo o cargá tus altas por mes.', examples);
  await take.tap(examples.getByRole('button', { name: /^Venta media/ }), { settle: 1200 });
  const result = main.getByRole('region', { name: 'Resultado' });
  const total = result.getByText('Total estimado del período', { exact: true });
  const calendar = result.getByRole('heading', { name: 'Calendario de cobros' });
  await total.scrollIntoViewIfNeeded();
  await take.say('Mirá el «Total estimado del período» y el «Calendario de cobros». Es una estimación.', [total.locator('xpath=..'), calendar]);
  await take.clear();

  const statsLink = nav.getByRole('link', { name: 'Mis estadísticas', exact: true });
  await take.say('Tus números de trabajo están en «Mis estadísticas».', statsLink);
  const period = main.getByRole('region', { name: 'Período' });
  await take.go(statsLink, () => period.waitFor());
  await take.say('Elegí el período. Acá, «Este mes».', period);
  await take.tap(period.getByRole('button', { name: 'Este mes', exact: true }), { settle: 900 });
  const contacts = card('Mis contactos');
  await contacts.scrollIntoViewIfNeeded();
  await take.say('Contactos reales: lo que registraste con El Ceibo, Hostería del Lago y los demás.', contacts);
  await take.say('Ojo: abrir WhatsApp o guardar un borrador no cuenta como contacto real.', contacts);
  const sales = card('Mis ventas');
  await take.say('En «Mis ventas» está la de El Ceibo, en «Confirmadas».', sales);
  const evolution = card('Evolución');
  await evolution.scrollIntoViewIfNeeded();
  await take.say('«Evolución» dibuja tus contactos día por día. Solo ves tus números.', evolution);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
