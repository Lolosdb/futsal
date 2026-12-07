const CACHE_NAME = 'futsal-live-v148';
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
  './css/layout.css?v=46',
  './css/components.css?v=112',
  './js/db.js?v=2',
  './js/export.js?v=2',
  './js/timer.js',
  './js/state.js?v=46',
  './js/report.js?v=29',
  './js/ui-kit.js?v=10',
  './js/ui-squad.js?v=34',
  './js/ui-matches.js?v=38',
  './js/ui-live.js?v=71',
  './js/ui-timeline.js?v=12',
  './js/ui-stats.js?v=24',
  './js/app.js?v=18'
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

// Estrategia Network-First con timeout corto (1.8s) y fallback garantizado a caché para pabellones sin cobertura o con señal débil
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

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
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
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
