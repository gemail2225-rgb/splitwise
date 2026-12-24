const CACHE_NAME = "splitwise-shell-v3";
const APP_SHELL = ["./", "./index.html", "./manifest.json", "./css/tailwind.css", "./js/store.js", "./js/app.js", "./js/firebase-init.js", "./js/firebase-db.js", "./js/firebase-auth.js", "./icons/app-icon.svg"];
const NETWORK_FIRST_PATHS = new Set([
  "/", "/index.html", "/manifest.json", "/css/tailwind.css",
  "/js/store.js", "/js/app.js", "/js/firebase-init.js", "/js/firebase-db.js", "/js/firebase-auth.js"
]);
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const networkFirst = request.mode === "navigate" || NETWORK_FIRST_PATHS.has(url.pathname);
  event.respondWith((async () => {
    if (networkFirst) {
      try {
        const response = await fetch(request, { cache: "no-cache" });
        if (response.ok) await caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
        return response;
      } catch {
        return await caches.match(request) || (request.mode === "navigate" ? await caches.match("./index.html") : undefined) || Response.error();
      }
    }
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) await caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
    return response;
  })());
});
