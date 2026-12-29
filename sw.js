const CACHE_VERSION = 'v6';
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
  './src/core/voice-amounts.js',
  './src/core/voice-dates.js',
  './src/core/voice-accounts.js',
  './src/core/voice-categories.js',
  './src/core/voice-parser.js',
  './src/core/validation.js',
  './src/core/csv.js',
  './src/db/indexeddb.js',
  './src/db/migrations.js',
  './src/db/repository.js',
  './src/services/state.js',
  './src/services/speech.js',
  './src/services/storage-persistence.js',
  './src/services/pin-lock.js',
  './src/ui/icons.js',
  './src/ui/toast.js',
  './src/ui/sheet.js',
  './src/ui/numeric-input.js',
  './src/ui/charts.js',
  './src/ui/file-utils.js',
  './src/ui/tx-row.js',
  './src/ui/quick-add-manual.js',
  './src/ui/quick-add-voice.js',
  './src/ui/quick-add.js',
  './src/ui/view-dashboard.js',
  './src/ui/view-history.js',
  './src/ui/view-budget.js',
  './src/ui/view-settings.js',
];

function isVersionedCodeAsset(url) {
  const path = url.pathname;
  return (
    path.endsWith('.js')
    || path.endsWith('.css')
    || path.endsWith('.webmanifest')
  );
}

function fetchWithTimeout(request, timeoutMs = 1800) {
  if (typeof AbortController === 'undefined') {
    return fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

function safeCachePut(cacheKey, response) {
  return caches.open(CACHE_NAME)
    .then((cache) => cache.put(cacheKey, response))
    .catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(
      PRECACHE_ASSETS.map(async (assetUrl) => {
        // Bypass Safari's HTTP disk cache so every new SW version installs fresh files
        const req = new Request(assetUrl, { cache: 'reload', credentials: 'same-origin' });
        const resp = await fetch(req);
        if (resp && resp.ok) {
          await cache.put(assetUrl, resp);
        } else {
          throw new Error(`No se pudo precargar ${assetUrl}`);
        }
      })
    ))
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

  // Navigation HTML: network-first with short 1.8s lie-fi timeout (Safari-safe no-cache)
  if (request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
    const netReq = new Request('./index.html', {
      cache: 'no-cache',
      credentials: 'same-origin',
    });

    event.respondWith(
      fetchWithTimeout(netReq, 1800)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            safeCachePut('./index.html', response.clone());
          }
          return response;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // Versioned code & manifest: cache-first for instant boot (updated atomically via CACHE_VERSION)
  if (isVersionedCodeAsset(url)) {
    event.respondWith(
      caches.match(request, { ignoreSearch: true })
        .then((hit) => hit || caches.match(request.url, { ignoreSearch: true }))
        .then((cached) => {
          if (cached) return cached;
          const netReq = new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' });
          return fetchWithTimeout(netReq, 4000).then((response) => {
            if (response && response.ok && response.type === 'basic') {
              safeCachePut(request.url, response.clone());
            }
            return response;
          });
        })
    );
    return;
  }

  // Static images/icons: cache-first with safe background refresh
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            safeCachePut(request, response.clone());
          }
          return response;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
