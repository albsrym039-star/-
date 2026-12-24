// Minimal zero-cache Service Worker solely to enable direct native app installation.
// Requests pass straight to the network so updates always appear immediately without stale cache.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (typeof caches !== 'undefined') {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
        } catch {
          // Ignore cache cleanup errors.
        }
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only intercept same-origin requests; leave external APIs, fonts, and OAuth redirects untouched.
  if (url.origin !== self.location.origin) return;

  // Never interfere with manifest/service-worker fetches or Vite dev client internals.
  if (
    url.pathname === '/sw.js' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@fs')
  ) {
    return;
  }

  event.respondWith(
    fetch(req).catch(() => {
      return new Response('تعذّر الاتصال بالشبكة حالياً. يرجى المحاولة مرة أخرى.', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }),
  );
});
