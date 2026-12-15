const CACHE_VERSION = "sn-workspace-shell-v4";
const OFFLINE_URL = "/offline.html";
const APP_SHELL = [
  OFFLINE_URL,
  "/favicon.png",
  "/apple-touch-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/assets/company/sn-logo-mark-small.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("sn-workspace-") && key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  if (!["image", "style", "script", "font"].includes(request.destination)) return;
  if (["style", "script"].includes(request.destination)) {
    // A new build has new content hashes. Unversioned files stay network-first.
    const hashed = /^\/assets\/[^/]+-[\w-]{8,}\.(?:js|css)$/.test(url.pathname);
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_VERSION).catch(() => null);
      if (hashed && cache) {
        const cached = await cache.match(request).catch(() => null);
        if (cached) return cached;
      }
      try {
        const response = await fetch(request);
        if (cache && response.ok && response.type === "basic" && !response.redirected
            && !/no-store|private/i.test(response.headers.get("cache-control") || "")) {
          event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
        }
        return response;
      } catch (error) {
        const fallback = await cache?.match(request);
        if (fallback) return fallback;
        throw error;
      }
    })());
    return;
  }
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      return network;
    })
  );
});
