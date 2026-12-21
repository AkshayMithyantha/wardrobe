// Service worker: makes the app installable and keeps a copy of the app's own files.
// Strategy: network first (revalidating past GitHub Pages' 10-minute HTTP cache), so a
// commit shows up on the next app open; the cached copy is used only when the network fails.
// Requests to Google, Gemini and Open-Meteo are never touched.

const CACHE = 'wardrobe-shell-v1';
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('wardrobe-shell-') && key !== CACHE)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = request.mode === 'navigate'
      ? fetch(request.url, { cache: 'no-cache' })
      : fetch(request, { cache: 'no-cache' });
    const response = await withTimeout(fresh, NETWORK_TIMEOUT_MS);
    if (response.ok) {
      await cache.put(stripHash(request.url), response.clone());
    }
    return response;
  } catch (error) {
    const cached = await cache.match(stripHash(request.url), { ignoreSearch: true });
    if (cached) return cached;
    throw error;
  }
}

function stripHash(href) {
  const url = new URL(href);
  url.hash = '';
  return url.href;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Network timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}
