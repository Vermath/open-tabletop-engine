// The build inserts a version and the exact offline entry graph before this file.
// Cache only the public offline client and its static resources. Personal data stays out of Cache Storage.
const prefix = "otte-offline-shell:";
const cacheName = prefix + version;
const files = new Set(Object.keys(assets));

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(Object.entries(assets).map(([url, integrity]) => new Request(url, {
      mode: "same-origin", redirect: "error", cache: "reload", integrity
    })));
  })());
});

// Let existing games finish before swapping workers. Never reload an open table.
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  const path = url.pathname;
  if (request.mode === "navigate" && (path === "/" || path === "/index.html" || path === "/offline.html")) {
    event.respondWith(fetch(request).catch(async error => {
      const sheet = await caches.match("/offline.html", { cacheName });
      if (!sheet) throw error;
      return sheet;
    }));
  } else if (files.has(path) && path !== "/offline.html") {
    event.respondWith(caches.match(path, { cacheName }).then(hit => hit || fetch(request)));
  }
});
