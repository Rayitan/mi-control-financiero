const CACHE_VERSION = 'v2';
const CACHE_NAME = `mis-finanzas-${CACHE_VERSION}`;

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
  './src/services/storage-persistence.js',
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

function isAppShellOrCode(url) {
  const path = url.pathname;
  return (
    path.endsWith('/')
    || path.endsWith('.html')
    || path.endsWith('.js')
    || path.endsWith('.css')
    || path.endsWith('.webmanifest')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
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

  // Network-first for navigation and app code (HTML/JS/CSS/manifest) so releases arrive promptly
  if (request.mode === 'navigate' || isAppShellOrCode(url)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            const cacheKey = request.mode === 'navigate' ? './index.html' : request;
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
          }
          return response;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return caches.match(request);
        })
    );
    return;
  }

  // Cache-first with background refresh for static images/icons
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
