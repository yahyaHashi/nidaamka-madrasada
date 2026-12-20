const CACHE_VERSION = 'v13';
const APP_SHELL_CACHE = `app-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `runtime-${CACHE_VERSION}`;
const NAVIGATION_FALLBACK_URL = '/index.html';

const CORE_ASSETS = [
  '/',
  NAVIGATION_FALLBACK_URL,
  '/attendance',
  '/manifest.webmanifest',
  '/mainLogo.png',
  '/welcome.png',
  '/icons/icon-192-v5.png',
  '/icons/icon-512-v5.png',
  '/icons/icon-192-maskable-v5.png',
  '/icons/icon-512-maskable-v5.png',
  '/icons/apple-touch-icon-v5.png',
];

const extractAssetUrlsFromHtml = (html) => {
  const urls = new Set();
  const regex = /\b(?:href|src)=["'](\/[^"']+)["']/g;
  let match = null;
  while ((match = regex.exec(html))) {
    const url = match[1];
    if (!url) continue;
    if (url.startsWith('/assets/')) urls.add(url);
    if (url.startsWith('/icons/')) urls.add(url);
  }
  return Array.from(urls);
};

const cacheSafeAddAll = async (cache, urls) => {
  await Promise.all(
    (Array.isArray(urls) ? urls : []).map(async (url) => {
      try {
        await cache.add(url);
      } catch {
        // Ignore missing assets so SW install doesn't fail.
      }
    })
  );
};

const isSameOriginGet = (request) => {
  if (!request || request.method !== 'GET') return false;
  try {
    const url = new URL(request.url);
    return url.origin === self.location.origin;
  } catch {
    return false;
  }
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_SHELL_CACHE);
      await cacheSafeAddAll(cache, CORE_ASSETS);

      try {
        const response = await fetch(NAVIGATION_FALLBACK_URL, { cache: 'reload' });
        if (response && response.ok) {
          const html = await response.clone().text();
          await cache.put(NAVIGATION_FALLBACK_URL, response);
          const assetUrls = extractAssetUrlsFromHtml(html);
          await cacheSafeAddAll(cache, assetUrls);
        }
      } catch {
        // Ignore failures; cached core assets are still usable.
      }

      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (key === APP_SHELL_CACHE || key === RUNTIME_CACHE) return Promise.resolve();
          return caches.delete(key);
        })
      );
      self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  const messageType = event?.data?.type;
  if (messageType === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!isSameOriginGet(request)) return;

  const url = new URL(request.url);
  if (url.pathname === '/sw.js') {
    // Always bypass caches for SW itself to allow updates.
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(APP_SHELL_CACHE);
            // Cache under a stable key so all routes can fall back offline.
            await cache.put(NAVIGATION_FALLBACK_URL, response.clone());
          }
          return response;
        } catch {
          const cached = await caches.match(NAVIGATION_FALLBACK_URL);
          return (
            cached ||
            new Response('Offline', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(RUNTIME_CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        // Nothing cached and network failed.
        return new Response('Offline', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })()
  );
});
