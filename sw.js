/* ADULTGPT service worker — caches the app shell only.
   Bump CACHE_VERSION whenever you deploy changed files. */
const CACHE_VERSION = "adultgpt-shell-v5";
const SHELL = [
  "index.html", "manifest.json",
  "themes.css", "style.css", "responsive.css", "glass.css", "images.css",
  "config.js", "storage.js", "api.js", "imgtools.js", "turnstile.js", "imageapi.js", "markdown.js", "ui.js", "settings.js", "images.js", "chat.js", "app.js",
  "logo-icon.png", "logo-full.png", "bg-art.webp",
  "Inter-400.woff", "Inter-500.woff", "Inter-600.woff", "Inter-700.woff",
  "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Same-origin GET only. The chat API is cross-origin and is never touched here. */
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const key = req.mode === "navigate" ? "index.html" : req;
    const cached = await cache.match(key, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res && res.ok && res.type === "basic") cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    const res = await network;
    if (res) return res;
    if (req.mode === "navigate") { const shell = await cache.match("index.html"); if (shell) return shell; }
    return Response.error();
  })());
});
