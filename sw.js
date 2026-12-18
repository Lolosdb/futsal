const CACHE_NAME = 'futsal-live-v152';
const NETWORK_TIMEOUT_MS = 1800;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest?v=4',
  './assets/icons/icon-192.png?v=4',
  './assets/icons/icon-512.png?v=4',
  './assets/icons/icon-192-maskable.png?v=4',
  './assets/icons/icon-512-maskable.png?v=4',
  './assets/icons/apple-touch-icon.png?v=4',
  './css/tokens.css?v=4',
  './css/layout.css?v=48',
  './css/components.css?v=114',
  './js/db.js?v=4',
  './js/export.js?v=4',
  './js/timer.js?v=2',
  './js/state.js?v=50',
  './js/report.js?v=31',
  './js/ui-kit.js?v=11',
  './js/ui-squad.js?v=36',
  './js/ui-matches.js?v=41',
  './js/ui-live.js?v=74',
  './js/ui-timeline.js?v=14',
  './js/ui-stats.js?v=26',
  './js/app.js?v=20'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Cache-First con actualización en segundo plano para assets con versión (?v=),
// y Network-First con timeout corto (1.8s) para navegación HTML en pabellones sin cobertura.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigate = event.request.mode === 'navigate' || url.pathname.endsWith('/index.html') || url.pathname === '/';
  const isVersionedAsset = !isNavigate && url.searchParams.has('v');

  if (isVersionedAsset) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(event.request).then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
          }
          return response;
        });
      })
    );
    return;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  const netReq = new Request(event.request.url, {
    method: 'GET',
    cache: 'no-cache',
    signal: controller.signal
  });

  event.respondWith(
    fetch(netReq)
      .then((response) => {
        clearTimeout(timeoutId);
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)));
        }
        return response;
      })
      .catch(async () => {
        clearTimeout(timeoutId);
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return (await caches.match('./index.html')) || (await caches.match('./'));
        }
        return Response.error();
      })
  );
});
