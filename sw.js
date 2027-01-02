// GeoNEXA - Service Worker
// Network-first for HTML/JS so code changes are never served stale
// during active development — falls back to cache only if offline.
// Cache-first for genuinely static assets (images, manifest) for speed.
// Supabase API/Edge Function calls always go straight to the network.

const CACHE_NAME = 'geonexa-cache-v254';

const CORE_ASSETS = [
  './manifest.json',
  './logo.png',
  './icon-192.png',
  './offline.html'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(CORE_ASSETS).catch(() => Promise.resolve())
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  event.waitUntil(self.registration.navigationPreload ? self.registration.navigationPreload.enable().catch(() => {}) : Promise.resolve());
  self.clients.claim();
});

self.addEventListener('push', (event) => {
  let d = {}; try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'GeoNEXA', { body: d.body || '', icon: './icon-192.png', badge: './icon-192.png', data: { url: d.url || 'alerts.html' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || 'alerts.html', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) { if ('focus' in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Never cache/interfere with Supabase (auth, database, storage, Edge Functions)
  // or any non-GET request — those must always hit the network fresh.
  if (url.hostname.endsWith('supabase.co') || req.method !== 'GET') {
    return;
  }

  // Parcel tiles/index files on R2 are read in byte ranges by the map: never cache or answer those here.
  if (req.headers.has('range') || url.hostname.endsWith('r2.dev') || /\.pmtiles$/i.test(url.pathname)) {
    return;
  }

  // Third-party libraries (Leaflet, Supabase JS, fonts, map icons...) are versioned
  // by URL, so serve them from cache instantly and refresh quietly in the background.
  if (url.origin !== self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req).then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return response;
        }).catch(() => cached);
        return cached || net;
      })
    );
    return;
  }

  const isCodeOrMarkup = url.pathname.endsWith('.html') || url.pathname.endsWith('.js') || url.pathname === '/' || req.mode === 'navigate';

  // Versioned scripts (file.js?v=N) change URL whenever they change, so the cache is always right: instant.
  if (url.search.indexOf('v=') !== -1 && /\.(js|css)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((response) => {
        if (response && response.ok) { const clone = response.clone(); caches.open(CACHE_NAME).then((c) => c.put(req, clone)); }
        return response;
      }))
    );
    return;
  }

  if (isCodeOrMarkup) {
    // Network-first: always get the latest code. Only fall back to
    // whatever's cached if the network genuinely fails (offline).
    event.respondWith(
      (event.preloadResponse ? Promise.resolve(event.preloadResponse) : Promise.resolve(undefined))
        .then((pre) => pre || Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]))
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          return response;
        })
        .catch(() => caches.match(req).then((c) => c || (req.mode === 'navigate' ? caches.match('./offline.html') : Response.error())))
    );
    return;
  }

  // Cache-first for static assets (images, fonts, manifest) — these
  // rarely change, so instant-from-cache is worth it here.
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
