const VERSION = "v2-32c83678";
const SHELL_CACHE = "fpga-shell-" + VERSION;
const DATA_CACHE = "fpga-data-v2";
const BOOK_CACHE = "fpga-notes-offline-v2";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/icon-maskable-512.png",
  "./books/bridge.css",
  "./books/bridge.js",
  "./data/catalog.json",
  "./data/unilog_bf16.json",
  "./data/study_all.json",
  "./data/milestone_report.json",
  "./data/rotationquant.json",
  "./data/quizzes.json",
  "./data/search_index.json"
];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(CORE_ASSETS);
    self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(k => k.startsWith("fpga-shell-") && k !== SHELL_CACHE)
        .map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Data JSON & books: network-first so newly pushed notes show immediately, fallback to cache offline
  if (url.pathname.includes("/data/") || url.pathname.includes("/books/")) {
    const bucket = url.pathname.includes("/books/") ? BOOK_CACHE : DATA_CACHE;
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const copy = res.clone();
          event.waitUntil(caches.open(bucket).then(c => c.put(req, copy)).catch(() => {}));
        }
        return res;
      } catch {
        const hit = (await caches.match(req, { ignoreSearch: true })) ||
                    (await caches.open(BOOK_CACHE).then(c => c.match(req, { ignoreSearch: true })));
        return hit || Response.error();
      }
    })());
    return;
  }

  // App shell: network-first with cache fallback
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res && res.ok) {
        const copy = res.clone();
        event.waitUntil(caches.open(SHELL_CACHE).then(c => c.put(req.mode === "navigate" ? "./index.html" : req, copy)).catch(() => {}));
      }
      return res;
    } catch {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === "navigate") return (await caches.match("./index.html")) || Response.error();
      return Response.error();
    }
  })());
});
