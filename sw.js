// Liefert die festgehaltene Fassung der App aus. Was hier liegt, entscheidet update.js.
const base = new URL('./', self.location).href;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || !u.href.startsWith(base) || u.searchParams.has('upd')) return;
  e.respondWith((async () => {
    const meta = await caches.open('df-meta'), active = await meta.match('active');
    if (active) {
      const key = u.origin + u.pathname, page = e.request.mode === 'navigate' && key === base;
      const hit = await (await caches.open(await active.text())).match(page ? base + 'index.html' : key);
      if (hit) return hit;
    }
    return fetch(e.request);
  })());
});
