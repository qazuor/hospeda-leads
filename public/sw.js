/* Hospeda CRM service worker (spec 115 §5.8): shows push notifications and opens the CRM on click. No fetch handler: nothing is cached. */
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
  // The endpoint reads SuperJSON, so the body is the {json} envelope. Mark the notice as read in parallel with opening: the window does not wait for it, but the worker stays alive until both finish.
  const read = id
    ? fetch('/_api/notices', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { action: 'read', ids: [id] } }) }).catch(() => {})
    : Promise.resolve();
  const open = (async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const crm = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (crm) {
      try { await crm.focus(); await crm.navigate(target); return; } catch { /* an uncontrolled tab cannot be navigated: open a new window */ }
    }
    await self.clients.openWindow(target);
  })();
  event.waitUntil(Promise.all([read, open]));
});
