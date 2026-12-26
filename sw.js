const CACHE_NAME = 'mis-finanzas-v1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png',
  './styles/tokens.css',
  './styles/base.css',
  './styles/layout.css',
  './styles/components.css',
  './src/app.js',
  './src/core/constants.js',
  './src/core/colombia-time.js',
  './src/core/currency.js',
  './src/core/learning.js',
  './src/core/calculations.js',
  './src/core/voice-parser.js',
  './src/core/validation.js',
  './src/core/csv.js',
  './src/db/indexeddb.js',
  './src/db/repository.js',
  './src/services/state.js',
  './src/services/speech.js',
  './src/ui/icons.js',
  './src/ui/toast.js',
  './src/ui/sheet.js',
  './src/ui/charts.js',
  './src/ui/file-utils.js',
  './src/ui/tx-row.js',
  './src/ui/quick-add.js',
  './src/ui/view-dashboard.js',
  './src/ui/view-history.js',
  './src/ui/view-budget.js',
  './src/ui/view-settings.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((cached) => {
        if (cached) {
          // Serve cached shell immediately and update in background when online
          fetch(request)
            .then((response) => {
              if (response && response.ok) {
                caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', response.clone()));
              }
            })
            .catch(() => {});
          return cached;
        }
        return fetch(request).catch(() => caches.match('./index.html'));
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
