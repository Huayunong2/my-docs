/* 每日总结仅缓存公开的应用外壳和带内容哈希的构建资源。更新外壳时递增版本。 */
const CACHE = "daily-summary-v22";
const SHELL = "/index.html";
const ICONS = [
  "/manifest.webmanifest", "/icon.svg", "/favicon.svg", "/category-icons.svg",
  "/icon-192.png", "/icon-512.png", "/icon-maskable.png", "/apple-touch-icon.png",
];
const asset = /^\/assets\/[\w.-]+-[\w-]{8}\.(js|css|woff2?)$/;
const types = { js: /^(text|application)\/(java|ecma)script\b/i, css: /^text\/css\b/i, woff: /^font\//i, woff2: /^font\//i };

function cacheable(response) {
  return response.status === 200 && !response.redirected &&
    !/\b(no-store|private)\b/i.test(response.headers.get("Cache-Control") || "");
}

async function install() {
  const cache = await caches.open(CACHE);
  const shell = await fetch(SHELL, { cache: "reload" });
  if (!cacheable(shell) || !shell.headers.get("Content-Type")?.startsWith("text/html")) {
    throw new Error("App shell unavailable");
  }
  await cache.put(SHELL, shell.clone());
  // The first page loaded before this worker took control. Reuse the HTTP cache for its entry files.
  const html = await shell.text();
  const entries = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)]
    .map(match => match[1]).filter(path => asset.test(path));
  await Promise.all([...ICONS, ...new Set(entries)].map(async path => {
    const entry = asset.exec(path);
    const response = await fetch(path, { cache: entry ? "force-cache" : "reload" });
    const type = response.headers.get("Content-Type") || "";
    if (entry && (!cacheable(response) || !types[entry[1]].test(type))) throw new Error("App entry unavailable");
    if (cacheable(response) && !type.startsWith("text/html")) {
      await cache.put(path, response);
    }
  }));
}

self.addEventListener("install", event => {
  event.waitUntil(install().then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => /^daily-summary-v\d+$/.test(key) && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

async function staticResource(event, ext) {
  const { request } = event;
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(request).catch(() => null);
  if (hit) return hit;
  const response = await fetch(request);
  // Missing assets can return the SPA's HTML fallback with a 200 status.
  if (cache && ext && cacheable(response) && types[ext].test(response.headers.get("Content-Type") || "")) {
    event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
  }
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("Range")) return;
  const url = new URL(request.url);
  if (url.origin !== location.origin || /^\/(api|health)(\/|$)/.test(url.pathname)) return;
  if (request.mode === "navigate") {
    // Never use the visited URL (or its search parameters) as a cache key.
    event.respondWith(fetch(request).catch(async error => {
      const shell = await (await caches.open(CACHE)).match(SHELL);
      if (!shell) throw error;
      return shell;
    }));
    return;
  }
  if (url.search || request.cache === "no-store") return;
  const match = asset.exec(url.pathname);
  if (match || ICONS.includes(url.pathname)) event.respondWith(staticResource(event, match?.[1]));
});
