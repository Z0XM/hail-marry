// Hail Marry service worker: works offline with the last trip you loaded.
// - Pages: network first, fall back to the cached app shell.
// - Build assets (/_next/static): cache first (they're content-hashed).
// - Trip data (GET /api/trip, /api/trip/plan, /api/live): network first, fall back to the last good copy.
// Everything else (writes, auth, AI) goes straight to the network.

const VERSION = "hm-v1";
const SHELL = `${VERSION}-shell`;
const DATA = `${VERSION}-data`;
const ASSETS = `${VERSION}-assets`;
const DATA_PATHS = ["/api/trip", "/api/trip/plan", "/api/live", "/api/me"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/"]).catch(() => {})));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(req, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(fallbackUrl ?? req, res.clone());
    return res;
  } catch {
    const hit = (await cache.match(fallbackUrl ?? req)) ?? (fallbackUrl ? undefined : await cache.match(req, { ignoreSearch: true }));
    if (hit) return hit;
    throw new Error("offline");
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Only the main app page is cached; admin/login just need the network.
    if (url.pathname === "/") e.respondWith(networkFirst(req, SHELL, "/"));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/pwa-icon/")) {
    e.respondWith(
      caches.open(ASSETS).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
    return;
  }
  if (DATA_PATHS.includes(url.pathname)) e.respondWith(networkFirst(req, DATA));
});
