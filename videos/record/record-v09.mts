import { readFile } from 'node:fs/promises';
import { whatsappWebPage, type DemoChat, type DemoMessage } from '../demo/whatsapp-web.js';
import { recordTake } from './lib/take.js';

/**
 * Video 9 «Camino automático: el panel en WhatsApp Web», desktop. Script: guiones/v09.md. Checkpoint 7: `npm run seed -- 7 >
 * seed.json`, then export CRM_VIDEO_SEED=<that file> (the take reads Sofía's script token and the text she sent Laura in video 7).
 * WhatsApp Web is a local page (demo/whatsapp-web.ts) and the REAL user script, as the CRM serves it, runs on it: a small shim
 * stands in for Tampermonkey's GM_* functions and forwards the script's CRM requests from Node to the local CRM.
 */
const env = process['env'];
const crmUrl = env.CRM_URL ?? '';
const seed = JSON.parse(await readFile(env.CRM_VIDEO_SEED ?? '', 'utf8')) as { scriptToken?: string; whatsappText?: string; seededAt?: string };
if (!seed.scriptToken || !seed.whatsappText || !seed.seededAt) throw new Error('CRM_VIDEO_SEED must be the output of `npm run seed -- 7`.');
/** The production origin baked into the served script; its requests are sent to the local CRM instead. */
const SCRIPT_BASE = 'https://crm.hospeda.com.ar';
const WHATSAPP = 'https://web.whatsapp.com/';
const LAURA = '5493447000001@c.us';

const take = await recordTake({ video: 'v09', device: 'desktop' });
const { page } = take;
const context = page.context();

// WhatsApp shows minutes only: the chat is dated in the minute after the seed opened the WhatsApp, so in «Historia» Laura answers
// after Sofía wrote, never before.
const chatMinute = Math.ceil((Date.parse(seed.seededAt) + 1000) / 60000) * 60000;
if (Date.now() < chatMinute) await new Promise((done) => setTimeout(done, chatMinute - Date.now() + 500));
const minutesAgo = (n: number): Date => new Date(Date.now() - n * 60000);
const messages: DemoMessage[] = [
  { id: `true_${LAURA}_3EB0VIDEODEMO0001`, out: true, at: new Date(), author: 'Sofía Medina', text: seed.whatsappText },
  { id: `false_${LAURA}_3EB0VIDEODEMO0002`, out: false, at: new Date(), author: 'Laura Benítez', text: 'Sí, somos nosotros' },
  { id: `false_${LAURA}_3EB0VIDEODEMO0003`, out: false, at: new Date(), author: 'Laura Benítez', text: '¿De qué se trata?' },
];
const clock = (at: Date): string => new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
const chats: DemoChat[] = [
  { id: 'video-demo-laura', title: 'Laura Benítez', preview: '¿De qué se trata?', time: clock(new Date()), unread: 2, open: true },
  { id: 'video-demo-family', title: 'Familia', preview: 'Mañana a las 9 en lo de la abuela', time: clock(minutesAgo(40)) },
  { id: 'video-demo-team', title: 'Equipo Hospeda', preview: 'Martín: buen trabajo esta semana', time: clock(minutesAgo(95)) },
  { id: 'video-demo-carla', title: 'Carla', preview: 'Dale, nos vemos', time: 'ayer' },
  { id: 'video-demo-gym', title: 'Gimnasio', preview: 'Tu clase quedó reservada', time: 'ayer' },
];
const html = whatsappWebPage({ chats, title: 'Laura Benítez', subtitle: 'en línea', messages });

// The script as the CRM serves it, started once the page has a body (Tampermonkey's @run-at document-idle).
const script = await (await fetch(new URL('/userscripts/hospeda-crm.user.js', crmUrl))).text();
if (!script.includes(`const BASE = "${SCRIPT_BASE}"`)) throw new Error('The served user script no longer has the expected CRM base.');
await page.exposeFunction('__videoGmRequest', async ({ method, url, headers, data }: { method: string; url: string; headers: Record<string, string>; data: string | null }) => {
  const target = url.startsWith(SCRIPT_BASE) ? crmUrl + url.slice(SCRIPT_BASE.length) : url;
  if (!target.startsWith(crmUrl)) return { status: 0, text: '', headers: '' };
  const response = await fetch(target, { method, headers, body: data ?? undefined });
  return { status: response.status, text: await response.text(), headers: [...response.headers].map(([k, v]) => `${k}: ${v}`).join('\r\n') };
});
await context.addInitScript(`(() => {
  if (location.hostname !== 'web.whatsapp.com') return;
  const NS = 'video-gm:';
  window.unsafeWindow = window;
  window.GM_getValue = (key, fallback) => { const value = localStorage.getItem(NS + key); return value === null ? fallback : JSON.parse(value); };
  window.GM_setValue = (key, value) => localStorage.setItem(NS + key, JSON.stringify(value));
  window.GM_registerMenuCommand = () => 0;
  window.GM_xmlhttpRequest = (options) => {
    let aborted = false;
    window.__videoGmRequest({ method: options.method || 'GET', url: options.url, headers: options.headers || {}, data: typeof options.data === 'string' ? options.data : null }).then((r) => {
      if (aborted) return;
      let response = r.text;
      if (options.responseType === 'json') { try { response = JSON.parse(r.text); } catch { response = null; } }
      options.onload && options.onload({ status: r.status, response, responseText: r.text, responseHeaders: r.headers });
    }).catch((error) => { if (!aborted && options.onerror) options.onerror(error); });
    return { abort() { aborted = true; } };
  };
  // Video 8 connected this browser: the token is already saved. The panel starts closed and does not open by itself on a chat change: the seller opens it.
  if (localStorage.getItem(NS + 'hospeda-userscript-token') === null) { GM_setValue('hospeda-userscript-token', ${JSON.stringify(seed.scriptToken)}); GM_setValue('hospeda-userscript-open', false); GM_setValue('hospeda-userscript-auto-open', false); }
  document.addEventListener('DOMContentLoaded', () => { ${script}
  });
})()`);
await context.route(`${WHATSAPP}**`, (route) => route.request().resourceType() === 'document' ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }) : route.fulfill({ status: 204, body: '' }));

const launcher = page.locator('.launcher');
const panel = page.locator('.panel');
const lauraRow = page.locator('#pane-side [data-id="video-demo-laura"]');

try {
  await take.start(WHATSAPP, () => launcher.waitFor());
  await take.say('Con el script, WhatsApp Web te muestra el negocio de cada chat.', null);
  await take.say('Laura te respondió. Abrí su chat.', lauraRow);
  await take.go(lauraRow, () => page.locator('#main header').waitFor());
  await launcher.filter({ hasText: /^H\d+/ }).waitFor({ timeout: 20000 });
  await take.say('El botón de Hospeda muestra el código del negocio y cuántos mensajes nuevos hay.', launcher);
  await take.go(launcher, () => panel.getByText('Casa de Campo El Ceibo').first().waitFor());
  const nextTask = panel.getByText('Próxima tarea', { exact: true });
  await take.say('El panel dice qué negocio es, su estado y su «Próxima tarea».', [panel.getByText('Casa de Campo El Ceibo').first(), nextTask.locator('xpath=..')]);
  const newNotice = panel.getByText(/^En estado Nuevo solo se registran los mensajes recibidos/);
  await take.say('Ojo: en «Nuevo» se guardan solo los mensajes recibidos. Los tuyos no.', newNotice);
  const registerMessages = panel.getByRole('button', { name: 'Registrar mensajes', exact: true });
  await take.say('Para guardar la conversación, tocá «Registrar mensajes».', registerMessages);
  const preview = panel.getByText('Registrar en el CRM', { exact: true });
  await take.go(registerMessages, () => preview.waitFor());
  const confirm = panel.getByRole('button', { name: /^Registrar \d+ mensajes?$/ });
  await take.say('Ves cada mensaje marcado «Enviado» o «Recibido». Destildá lo que no quieras guardar.', [preview, confirm]);
  const sent = panel.locator('label.row').filter({ hasText: 'Enviado' });
  await take.say('Tu mensaje no se guarda con El Ceibo en «Nuevo»: destildalo.', sent);
  await take.tap(sent.getByRole('checkbox'), { settle: 500 });
  await take.say('Confirmá.', confirm);
  await take.clear();
  const summary = panel.getByText(/registrados · \d+ ya estaban · \d+ rechazados/);
  await take.go(confirm, () => summary.waitFor({ timeout: 20000 }));
  await take.say('El panel te dice cuántos se guardaron y cuántos ya estaban.', summary);
  const close = panel.getByRole('button', { name: 'Cerrar', exact: true });
  await take.go(close, () => panel.getByText(/^Responsable:/).waitFor());
  await take.say('Ojo: guardar los mensajes no cambia el estado. El Ceibo sigue en «Nuevo».', [panel.getByText(/^Responsable:/), panel.getByText('Nuevo', { exact: true })]);

  const registerCommunication = panel.getByRole('link', { name: 'Registrar comunicación', exact: true });
  // The panel scrolls inside its own card: bring the link into view before framing it.
  await registerCommunication.scrollIntoViewIfNeeded();
  await take.say('Ahora anotá qué pasó: tocá «Registrar comunicación».', registerCommunication);
  const dialog = page.getByLabel('Registrar comunicación');
  const step = (name: RegExp) => dialog.getByRole('group', { name });
  const option = (name: string) => dialog.getByRole('button', { name, exact: true });
  const crmTab = context.waitForEvent('page');
  // The link opens the business in a new CRM tab; the capture follows it in this one.
  await take.go(registerCommunication, async () => { const tab = await crmTab; await tab.waitForURL(/\/accounts\//); const url = tab.url(); await tab.close(); await page.goto(url); await step(/Cómo fue/).waitFor(); });
  await take.say('Se abre la ficha de El Ceibo, con «WhatsApp» ya elegido.', step(/Cómo fue/));
  await take.say('Hablaste con Laura, pero todavía no dijo si le interesa: «Hablamos».', step(/Qué pasó/));
  await take.tap(option('Hablamos'));
  await take.say('Elegí cuándo volvés a contactarla. Acá, «En 1 semana».', step(/Cuándo|Seguimiento/));
  await take.tap(option('En 1 semana'));
  const save = dialog.getByRole('button', { name: 'Guardar', exact: true });
  await take.say('Antes de guardar, ves cómo va a quedar.', [dialog.getByText(/Va a quedar/).first(), save]);
  await take.clear();
  const status = page.getByRole('button', { name: /^Estado: Contactado/ });
  await take.go(save, () => status.waitFor());
  await take.say('Recién ahora El Ceibo pasó a «Contactado», con la tarea agendada.', [status, page.getByText(/Próxima tarea/).first()]);
  const history = page.getByRole('region', { name: 'Historia', exact: true });
  const item = (text: string) => history.getByRole('listitem').filter({ hasText: text }).first();
  await take.say('En «Historia» quedaron los mensajes de Laura y lo que registraste.', [item('Hablaron por WhatsApp'), item('Te respondió por WhatsApp')]);
  await take.say('Ojo: si el panel no puede leer el chat, registrá desde la ficha y avisale al admin.', history);
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
