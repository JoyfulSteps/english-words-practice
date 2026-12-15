// Offline support. baee5d3713 is filled in by build.py, so each build refreshes the cached files.
const BUILD = "baee5d3713";
const APP_CACHE = "words-app-" + BUILD;
const APP_FILES = ["./", "index.html", "app.css", "core.js", "data.js", "app.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (ev) => {
  // cache: "reload" so a new build never stores an old file from the browser's HTTP cache
  ev.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith("words-app-") && n !== APP_CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (ev) => {
  // Only this site's own files, from its own cache. Word audio belongs to the dictionary: app.js reads that cache itself.
  if (ev.request.method !== "GET" || !ev.request.url.startsWith(self.registration.scope)) return;
  ev.respondWith(caches.open(APP_CACHE).then((c) => c.match(ev.request, { ignoreSearch: true })).then((hit) => hit || fetch(ev.request)));
});
