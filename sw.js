'use strict';
const scope = self.registration.scope;
const prefix = 'cena-web::' + scope + '::';
const key = prefix + '80de1b92d37c0aa';
const toURL = (path) => new URL(path, scope).href;
const files = new Set(["Barlow-Bold.woff", "Barlow-LICENSE.txt", "Inter-Bold.woff", "Inter-LICENSE.txt", "Inter-Regular.woff", "bridge.js", "demo-blender.svg", "demo-dragon.svg", "icons/apple-touch-icon.png", "icons/cena-icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "index.html", "intro.css", "intro.js", "manifest.webmanifest", "mark.svg", "profiles.css", "pwa.css", "pwa.js", "trailer.css", "ui.css", "ui.js", "vendor/hls.js-LICENSE.txt", "vendor/hls.min.js", "web-player.css", "web-player.js"].map(toURL));
const index = toURL('index.html');

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(key).then((cache) => cache.addAll(
    [...files].map((url) => new Request(url, {cache: 'reload'}))
  )));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(prefix) && k !== key).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const r = event.request;
  if (r.method !== 'GET' || r.headers.has('range') || !r.url.startsWith(scope)) return;
  const url = new URL(r.url);
  if (r.mode === 'navigate' && (url.href === scope || url.href === index)) {
    event.respondWith(caches.open(key).then(async (cache) => (await cache.match(index)) || fetch(r)));
  } else if (files.has(url.href)) {
    event.respondWith(caches.open(key).then(async (cache) => (await cache.match(r)) || fetch(r)));
  }
});
