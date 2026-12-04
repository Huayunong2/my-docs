/* 每日总结 Service Worker —— 静态资源离线缓存 */
// 变更静态资源后递增缓存版本，避免已安装的 PWA 长期继续使用旧 bundle。
const CACHE = "daily-summary-v21";
const PRECACHE = [
  "/", "/index.html", "/manifest.webmanifest", "/icon.svg", "/favicon.svg",
  "/category-icons.svg", "/icon-192.png", "/icon-512.png", "/icon-maskable.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  // API 数据不缓存（需要实时）
  if (url.pathname.startsWith("/api/")) return;

  // 静态资源：缓存优先（stale-while-revalidate）
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
