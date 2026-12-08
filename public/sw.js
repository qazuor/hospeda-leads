/* Hospeda CRM service worker (spec 115 §5.8): shows push notifications and opens the CRM on click. No fetch handler: nothing is cached. */
// Take over open tabs right away: the worker has no fetch handler, so an early activation changes nothing else.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const id = payload.id == null ? '' : String(payload.id);
  event.waitUntil(self.registration.showNotification(payload.title || 'Hospeda CRM', {
    body: payload.body || '',
    tag: 'notice-' + id,
    data: { id, link: payload.link || null },
    icon: '/icon-192.png',
    badge: '/icon-192.png',
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { id, link } = event.notification.data || {};
  // Only CRM links: anything else (or an unparsable link) opens the home page.
  let target = '/';
  try { const url = new URL(link || '/', self.location.origin); if (url.origin === self.location.origin) target = url.pathname + url.search + url.hash; } catch { target = '/'; }
  // A path like `//host` would resolve to another origin once opened.
  if (target.startsWith('//')) target = '/';
  // The endpoint reads SuperJSON, so the body is the {json} envelope. Mark the notice as read in parallel with opening: the window does not wait for it, but the worker stays alive until both finish.
  const read = id
    ? fetch('/_api/notices', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { action: 'read', ids: [id] } }) }).catch(() => {})
    : Promise.resolve();
  const open = (async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const crm = windows.filter((client) => { try { return new URL(client.url).origin === self.location.origin; } catch { return false; } });
    // Prefer the window the user is looking at. It is not navigated (a reload would lose what they typed): the app routes inside itself.
    const best = crm.find((client) => client.focused) || crm.find((client) => client.visibilityState === 'visible') || crm[0];
    if (best) {
      try { await best.focus(); best.postMessage({ type: 'notice-open', link: target }); return; } catch { /* the window went away: open a new one */ }
    }
    await self.clients.openWindow(target);
  })();
  event.waitUntil(Promise.all([read, open]));
});
