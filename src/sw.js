const CACHE_NAME = "gc-live-pwa-v1.1.0";

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./styles/main.css",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./vendor/plotly-basic.min.js",
  "./vendor/exceljs.min.js",
  "./assets/defaultCalibration.js",
  "./assets/excelTemplateB64.js",
  "./assets/googleDriveConfig.js",
  "./js/calcEngine.js",
  "./js/agilentParser.js",
  "./js/exportEngine.js",
  "./js/chartRenderer.js",
  "./js/googleDriveSync.js",
  "./js/adapters/interface.js",
  "./js/adapters/browserLocalAdapter.js",
  "./js/adapters/pythonApiAdapter.js",
  "./js/app.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  // Never intercept local Phase 2 Python API calls
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/") || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        // Stale-while-revalidate for HTML/JS/CSS when online
        fetch(req)
          .then((fresh) => {
            if (fresh && fresh.status === 200) {
              caches.open(CACHE_NAME).then((cache) => cache.put(req, fresh.clone()));
            }
          })
          .catch(() => {});
        return cached;
      }
      return fetch(req).then((fresh) => {
        if (fresh && fresh.status === 200) {
          caches.open(CACHE_NAME).then((cache) => cache.put(req, fresh.clone()));
        }
        return fresh;
      });
    })
  );
});
