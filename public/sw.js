/* BYB! service worker — cache static assets for instant loads.
   API requests are never cached: budget data must always be fresh. */

// Bumped whenever the caching rules change. Activating a new name deletes the
// old cache whole, which also clears hashed asset files from earlier releases
// that the stale-while-revalidate path below would otherwise keep for ever.
const CACHE_NAME = "byb-static-v3";
const PRECACHE = ["/", "/manifest.json", "/logo.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Never intercept API calls or non-GET requests
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) return;

  // Navigations: network first, fall back to cached shell when offline
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          // Only a good page becomes the offline shell. A 429 or 500 cached here
          // would be what the household sees every time they are offline.
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put("/", copy));
          }
          return res;
        })
        .catch(() => caches.match("/"))
    );
    return;
  }

  // Static assets: stale-while-revalidate
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetched = fetch(event.request)
        .then((res) => {
          if (res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || fetched;
    })
  );
});
