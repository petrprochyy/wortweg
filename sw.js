// Newest files when online, saved copies when offline or slow. Progress is not here: it lives in IndexedDB.
const CACHE = 'wortweg';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'engine.js', 'store.js', 'words.js', 'manifest.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/nunito.woff2', 'vendor/ts-fsrs.js'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(e.request, { signal: AbortSignal.timeout(3000) });
      if (!fresh.ok) throw new Error(fresh.status);
      await cache.put(e.request, fresh.clone()); // a download that stalls halfway also falls back to the saved copy
      return fresh;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) ?? Response.error();
    }
  })());
});
