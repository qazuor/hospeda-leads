import {
  CONNECTION_ATTRIBUTE, INSTALLED_ATTRIBUTE, INSTALLED_EVENT, RECHECK_EVENT, TOKEN_ACK_ATTRIBUTE, TOKEN_ACK_EVENT, TOKEN_EVENT, USER_ATTRIBUTE,
} from '../../userscript/src/announce.js';
import { USERSCRIPT_VERSION } from '../../userscript/src/version.js';
import { recordTake } from './lib/take.js';

/**
 * Video 8 «Camino automático: instalar el script de WhatsApp», desktop. Script: guiones/v08.md. Checkpoint 0 (`npm run seed -- 0`):
 * every checkpoint starts without script tokens. The browser looks like a regular one, so the CRM shows its real «install the
 * script» screen. Tampermonkey is simulated twice: its install tab is a local page, and after «Instalar» a stand-in script does on
 * every CRM page what the real one does there (announce its version, take the token from «Conectar este navegador», check it
 * with the real `/_api/userscript/status`, answer «Probar conexión»). The token is real and stays in this throwaway browser.
 */
const take = await recordTake({ video: 'v08', device: 'desktop', showUserscriptGate: true });
const { page } = take;
const context = page.context();
const crmUrl = process['env'].CRM_URL ?? '';
const SCRIPT_PATH = '/userscripts/hospeda-crm.user.js';

const names = JSON.stringify({ INSTALLED_ATTRIBUTE, CONNECTION_ATTRIBUTE, USER_ATTRIBUTE, INSTALLED_EVENT, RECHECK_EVENT, TOKEN_EVENT, TOKEN_ACK_ATTRIBUTE, TOKEN_ACK_EVENT, VERSION: USERSCRIPT_VERSION });
/** The stand-in for the installed script, run by the browser at the start of every page once «installed». */
const simulatedScript = `(() => {
  const n = ${names}, KEY = 'video-demo-script-token';
  const set = (name, value) => { const html = document.documentElement; if (!html) return; if (value === null) html.removeAttribute(name); else html.setAttribute(name, value); };
  const status = async (token) => { const r = await fetch('/_api/userscript/status', { headers: { Authorization: 'Bearer ' + token, 'X-Hospeda-Userscript-Version': n.VERSION } }); return r.ok ? r.json() : null; };
  const check = async () => {
    if (!document.documentElement) return;
    set(n.INSTALLED_ATTRIBUTE, n.VERSION);
    const token = localStorage.getItem(KEY);
    const answer = token ? await status(token).catch(() => null) : null;
    set(n.CONNECTION_ATTRIBUTE, !token ? 'missing-token' : answer ? 'connected' : 'rejected');
    set(n.USER_ATTRIBUTE, answer ? answer.user.email : null);
    document.dispatchEvent(new Event(n.INSTALLED_EVENT));
  };
  document.addEventListener(n.TOKEN_EVENT, async (event) => {
    const { token, nonce } = JSON.parse(event.detail);
    const answer = await status(token).catch(() => null);
    if (answer) localStorage.setItem(KEY, token);
    set(n.TOKEN_ACK_ATTRIBUTE, answer ? nonce : nonce + ':rejected');
    document.dispatchEvent(new Event(n.TOKEN_ACK_EVENT));
    await check();
  });
  document.addEventListener(n.RECHECK_EVENT, () => { void check(); });
  void check();
  document.addEventListener('DOMContentLoaded', () => { void check(); });
})()`;

/** Tampermonkey's install tab, simulated: the script's name, version and the two buttons the seller sees. The origin matches the
 * production host shown in the video's browser frame. */
const tampermonkeyPage = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Tampermonkey · Instalar</title><style>
  body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#f3f4f6;color:#1f2937}
  header{display:flex;align-items:center;gap:12px;padding:14px 28px;background:#222;color:#fff;font-weight:600;font-size:17px}
  .logo{width:30px;height:30px;border-radius:7px;background:#000;display:grid;grid-template-columns:1fr 1fr;padding:5px;gap:3px;box-sizing:border-box}
  .logo i{background:#fff;border-radius:50%}
  main{max-width:880px;margin:40px auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:32px 36px}
  h1{margin:0 0 4px;font-size:24px} .meta{color:#6b7280;margin:0 0 24px}
  dl{display:grid;grid-template-columns:160px 1fr;gap:8px 16px;margin:0 0 28px} dt{color:#6b7280} dd{margin:0}
  .actions{display:flex;gap:12px} button{font:inherit;font-weight:600;padding:10px 26px;border-radius:7px;border:1px solid #d1d5db;background:#fff;cursor:pointer}
  button.primary{background:#2563eb;border-color:#2563eb;color:#fff}
</style></head><body><header><span class="logo"><i></i><i></i></span>Tampermonkey</header><main>
  <h1>Hospeda CRM</h1><p class="meta">Versión ${USERSCRIPT_VERSION} · Instalación de un script de usuario</p>
  <dl><dt>Origen</dt><dd>crm.hospeda.com.ar${SCRIPT_PATH}</dd><dt>Corre en</dt><dd>CRM de Hospeda, WhatsApp Web, Instagram</dd><dt>Estado</dt><dd>No instalado</dd></dl>
  <div class="actions"><button class="primary" type="button">Instalar</button><button type="button">Cancelar</button></div>
</main></body></html>`;

// The install link opens the script file in a new tab: Tampermonkey takes over that tab with its install page.
await context.route(`**${SCRIPT_PATH}`, (route) => route.request().resourceType() === 'document' ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: tampermonkeyPage }) : route.continue());

const blocker = page.getByRole('alertdialog', { name: 'Instalá el script de Hospeda' });
const panel = page.getByRole('region', { name: 'En este navegador' });
const tokens = page.getByRole('region', { name: 'Tokens de este usuario' });
const before = page.getByRole('region', { name: 'Antes de instalar' });

try {
  await take.start('/', () => blocker.waitFor());
  await take.say('La primera vez que entrás desde la computadora, el CRM te pide el script de WhatsApp.', blocker.getByRole('heading', { name: 'Instalá el script de Hospeda' }));
  await take.say('Sin el script, el CRM queda bloqueado en la computadora. En el celular no hace falta.', blocker);
  const instructions = blocker.getByRole('link', { name: 'Ver instrucciones' });
  await take.say('Antes de instalarlo, mirá los pasos: tocá «Ver instrucciones».', [blocker.getByRole('link', { name: /Instalar ahora/ }), instructions]);
  await take.go(instructions, () => panel.getByText('No detectado', { exact: true }).waitFor());

  await take.say('Antes, instalá Tampermonkey en Chrome, Edge o Firefox.', before);
  await take.say('Ojo: en Chrome y Edge activá «Permitir scripts de usuario». Si no, no corre y no avisa.', before.getByRole('listitem').filter({ hasText: 'Chrome o Edge' }));
  const install = panel.getByRole('link', { name: /Instalar user script/ });
  await take.say('Tocá «Instalar user script».', [panel, install]);
  const installTab = context.waitForEvent('page');
  const confirm = page.getByRole('button', { name: 'Instalar', exact: true });
  await take.go(install, async () => { await (await installTab).close(); await page.goto(new URL(SCRIPT_PATH, crmUrl).toString()); await confirm.waitFor(); });

  await take.say('Tampermonkey te pide confirmar. Tocá «Instalar».', [page.getByRole('heading', { name: 'Hospeda CRM' }), confirm]);
  // Tampermonkey closes its tab after installing: back on the CRM tab, the page that was already open does not see the script yet.
  await take.go(confirm, async () => { await page.goto(new URL('/userscript', crmUrl).toString()); await panel.getByText('No detectado', { exact: true }).waitFor(); });
  await take.say('De vuelta en el CRM, recargá la página para que lo vea.', panel);
  await context.addInitScript(simulatedScript);
  await take.go(async () => { await page.reload(); }, () => panel.getByText('Instalado', { exact: true }).waitFor());
  await take.say('Ahora «En este navegador» dice «Instalado». Falta conectarlo.', panel.getByRole('status').first());

  await take.say('Conectalo con tu cuenta: creá un token para esta computadora.', tokens);
  const deviceName = tokens.getByRole('textbox', { name: 'Nombre del dispositivo' });
  await take.say('Ponele un nombre que la identifique.', deviceName);
  await take.type(deviceName, 'Notebook oficina');
  const create = tokens.getByRole('button', { name: 'Crear token' });
  await take.say('Tocá «Crear token».', create);
  const connect = tokens.getByRole('button', { name: 'Conectar este navegador' });
  await take.go(create, () => connect.waitFor());

  const reveal = tokens.getByRole('status').filter({ hasText: 'Conectá este navegador' });
  await take.say('Ojo: el token se ve una sola vez. Si algo falla, copialo y pegalo en el panel de WhatsApp Web.', [tokens.getByRole('button', { name: 'Copiar y abrir WhatsApp Web' }), tokens.getByRole('button', { name: 'Copiar token' })]);
  await take.say('Tocá «Conectar este navegador» y listo: no hace falta pegar nada.', [reveal, connect]);
  const done = tokens.getByRole('status').filter({ hasText: 'Listo: este navegador quedó conectado' });
  await take.go(connect, () => done.waitFor());
  await take.say('Este navegador quedó conectado.', [done, panel.getByRole('status', { name: 'Conexión' })]);
  const row = tokens.getByRole('listitem').filter({ hasText: 'Notebook oficina' });
  await take.say('El token es personal. Si dejás de usar esta computadora, tocá «Revocar».', row);

  const settings = page.getByRole('navigation').first().getByRole('link', { name: 'Configuración' });
  await take.say('Volvé a «Configuración» para confirmar que quedó bien.', settings);
  const whatsapp = page.getByRole('region', { name: 'WhatsApp', exact: true });
  await take.go(settings, () => whatsapp.waitFor());
  const probe = whatsapp.getByRole('button', { name: 'Probar conexión' });
  await take.say('Tocá «Probar conexión».', [whatsapp, probe]);
  await take.tap(probe, { settle: 1500 });
  const ok = whatsapp.getByText(/^Script instalado y conectado · versión /);
  await ok.waitFor();
  await take.say('Listo: script instalado y conectado.', ok);
  await take.say('Si sale una versión nueva, tocá «Actualizar» en el aviso y recargá WhatsApp Web.', whatsapp.getByRole('status'));
  await take.clear();
  await take.hold(1500);
} finally {
  await take.close();
}
