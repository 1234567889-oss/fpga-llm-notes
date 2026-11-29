const VERSION = "v1.0.0-20261129-050101-388428";
const PROFILE = "public";
const SHELL = ["./","./index.html","./style.css","./app.js","./state.js","./manifest.webmanifest","./assets/icon.svg","./assets/icon-192.png","./assets/icon-512.png","./assets/icon-maskable-512.png"];
const RESOURCES = [{"url":"./data/days/day00.json","bytes":598,"book":"study"},{"url":"./data/days/day01.json","bytes":4581,"book":"study"},{"url":"./data/days/day02.json","bytes":4362,"book":"study"},{"url":"./data/days/day03.json","bytes":4416,"book":"study"},{"url":"./data/papers.json","bytes":9237,"book":"papers"},{"url":"./data/quizzes.json","bytes":4989,"book":"shared"},{"url":"./data/search_index.json","bytes":20626,"book":"shared"},{"url":"./data/catalog.json","bytes":2199,"book":"shared"}];
const scope = new URL(self.registration.scope);
const scopeKey = encodeURIComponent(scope.pathname);
const shellCache = "fgl-shell-" + scopeKey + "-" + PROFILE + "-" + VERSION;
const dataCache = "fgl-data-v1-" + scopeKey + "-" + PROFILE + "-" + VERSION;
const bookCache = "fgl-books-v1-" + scopeKey + "-" + PROFILE + "-" + VERSION;
const cacheNames = [shellCache, dataCache, bookCache];
const keyFor = url => new URL(url, scope).href;
const shellPaths = new Set(SHELL.map(keyFor));
const library = new Map(RESOURCES.map(resource => [keyFor(resource.url), resource]));
const catalogUrl = keyFor("./data/catalog.json");
const bucket = resource => resource.url.startsWith("./books/") ? bookCache : dataCache;

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const shell = await caches.open(shellCache);
    await shell.addAll(SHELL.map(path => new Request(keyFor(path), {cache: "reload"})));
    const data = await caches.open(dataCache);
    await data.add(new Request(catalogUrl, {cache: "reload"}));
    await self.skipWaiting();
  })());
});

async function migrateLibrary(names) {
  const migrations = [
    ["fgl-data-v1-" + scopeKey + "-" + PROFILE + "-", dataCache],
    ["fgl-books-v1-" + scopeKey + "-" + PROFILE + "-", bookCache],
  ];
  for (const [prefix, destination] of migrations) {
    const cache = await caches.open(destination);
    const old = names.filter(name => name !== destination && name.startsWith(prefix)).sort().reverse();
    for (const name of old) {
      const previous = await caches.open(name);
      for (const request of await previous.keys()) {
        const resource = library.get(request.url);
        if (request.url === catalogUrl || !resource || bucket(resource) !== destination || await cache.match(request)) continue;
        const response = await previous.match(request);
        if (response) await cache.put(request, response);
      }
    }
  }
}

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    const prefixes = ["fgl-shell-", "fgl-data-v1-", "fgl-books-v1-"].map(prefix => prefix + scopeKey + "-");
    try {
      await migrateLibrary(names);
    } catch {
      // A failed cache write must not stop the new app shell from opening.
    }
    for (const name of names) {
      if (prefixes.some(prefix => name.startsWith(prefix)) && !cacheNames.includes(name)) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

async function networkFirst(key, cacheName, timeout = 3200) {
  const cache = await caches.open(cacheName);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(key, {cache: "no-store", signal: controller.signal});
    if (response.ok && response.type !== "opaque") {
      await cache.put(key, response.clone()).catch(() => {});
      return response;
    }
    if (response.status < 500) return response;
    return await cache.match(key) || response;
  } catch {
    return await cache.match(key) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}

async function archiveResponse(key) {
  const response = await networkFirst(key, bookCache, 5500);
  if (response.type !== "error") return response;
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>书册还未保存</title><h1>书册还未保存到本机</h1><p>联网后打开书册，或在「我的」中保存全部书册。</p>' +
    '<a href="../index.html#view-mine">返回研学库</a>', {headers: {"Content-Type": "text/html; charset=utf-8"}});
}

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  url.hash = "";
  const key = url.href;
  if (shellPaths.has(key)) {
    event.respondWith((async () => (await (await caches.open(shellCache)).match(key)) || fetch(event.request))());
  } else if (library.has(key)) {
    const resource = library.get(key);
    event.respondWith(resource.url.endsWith(".html") ? archiveResponse(key) : networkFirst(key, dataCache));
  }
});

async function cacheStatus() {
  const data = await caches.open(dataCache);
  const books = await caches.open(bookCache);
  const present = new Set((await Promise.all([data.keys(), books.keys()])).flat().map(request => request.url));
  const complete = new Map();
  let bytes = 0;
  let saved = 0;
  for (const resource of RESOURCES) {
    const found = present.has(keyFor(resource.url));
    if (found) {
      bytes += resource.bytes;
      saved++;
    }
    if (resource.book !== "shared") {
      complete.set(resource.book, (complete.get(resource.book) ?? true) && found);
    }
  }
  return {saved, total: RESOURCES.length, bytes, books: [...complete.values()].filter(Boolean).length};
}

async function cacheAll(port) {
  let remaining = [...RESOURCES];
  let failed = 0;
  await Promise.all(Array.from({length: 4}, async () => {
    while (remaining.length) {
      const resource = remaining.shift();
      const response = await networkFirst(keyFor(resource.url), bucket(resource), 15000);
      if (!response.ok) failed++;
      port.postMessage({type: "progress", ...await cacheStatus()});
    }
  }));
  port.postMessage({type: "done", failed, ...await cacheStatus()});
}

async function clearLibrary() {
  const existing = await (await caches.open(dataCache)).match(catalogUrl);
  await Promise.all([caches.delete(dataCache), caches.delete(bookCache)]);
  if (existing) await (await caches.open(dataCache)).put(catalogUrl, existing);
}

let queue = Promise.resolve();
self.addEventListener("message", event => {
  const port = event.ports[0];
  if (!port) return;
  const type = event.data?.type;
  if (!["status", "cache-all", "clear-library"].includes(type)) return;
  queue = queue.then(async () => {
    if (type === "cache-all") {
      await cacheAll(port);
      return;
    }
    if (type === "clear-library") await clearLibrary();
    port.postMessage({type: "done", ...await cacheStatus()});
  }).catch(() => port.postMessage({type: "error"}));
  event.waitUntil(queue);
});
