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

// A gateway outage can return a real HTTP response even though the host is
// down. Keep access denials and application errors visible to the browser.
async function loadDocument(request) {
  let response, failure;
  try {
    response = await fetch(request);
    if (![502, 503, 504].includes(response.status)) return response;
  } catch (error) {
    failure = error;
  }
  const offline = await caches.match("/offline.html", { cacheName }).catch(() => undefined);
  if (offline) return offline;
  if (response) return response;
  throw failure;
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search) return;
  const path = url.pathname;
  if (request.mode === "navigate" && (path === "/" || path === "/index.html" || path === "/offline.html")) {
    event.respondWith(loadDocument(request));
  } else if (files.has(path) && path !== "/offline.html") {
    event.respondWith(caches.match(path, { cacheName }).then(hit => hit || fetch(request)));
  }
});

// The address always names the open campaign, whichever screen is showing.
function showsTable(client, target) {
  const { pathname, hash } = new URL(client.url);
  return pathname === target.pathname && (!target.hash || hash.split("/")[2] === target.hash.split("/")[2]);
}

// A visible table already shows its own turn and roll prompts. Another campaign's table doesn't.
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let notice;
    try { notice = event.data.json(); } catch { return; }
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const target = new URL(String(notice.path), self.location.origin);
    if (notice.tag !== "test" && open.some(client => client.focused && showsTable(client, target))) return;
    await self.registration.showNotification(String(notice.title), {
      body: String(notice.body), tag: String(notice.tag), renotify: true,
      icon: "/tabletop-192.png", badge: "/tabletop-192.png", data: { path: String(notice.path) }
    });
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(event.notification.data?.path || "/", self.location.origin);
    if (target.origin !== self.location.origin) return;
    // Return to the open table. Navigating it could interrupt unsaved work.
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const table = open.find(client => showsTable(client, target));
    if (table) await table.focus();
    else await self.clients.openWindow(target.href);
  })());
});
