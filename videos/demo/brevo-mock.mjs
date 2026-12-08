/**
 * Preload for the CRM server while recording (`NODE_OPTIONS=--import <this file>`): Brevo's send endpoint answers like an accepted
 * email and nothing leaves the machine, so a take can show «Email enviado». It refuses to load unless the server runs against the
 * disposable video database, and every other request goes through untouched. Pair it with a fake `BREVO_API_KEY`: if this file were
 * not loaded, Brevo would reject that key and still send nothing.
 */
const env = process['env'];
const database = (() => { try { return new URL(env.DATABASE_URL ?? ''); } catch { return null; } })();
if (env.CRM_VIDEO_DATABASE !== '1' || !database || !['localhost', '127.0.0.1'].includes(database.hostname) || database.port !== '5492' || database.pathname !== '/crm_video') {
  throw new Error('brevo-mock: load it only for the disposable crm_video database (CRM_VIDEO_DATABASE=1, localhost:5492/crm_video).');
}
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (url.hostname !== 'api.brevo.com') return realFetch(input, init);
  if (url.pathname !== '/v3/smtp/email') return new Response('{"message":"video demo: not simulated"}', { status: 400, headers: { 'content-type': 'application/json' } });
  return new Response(JSON.stringify({ messageId: `<video-demo-${Date.now()}@demo.hospeda.test>` }), { status: 201, headers: { 'content-type': 'application/json' } });
};
