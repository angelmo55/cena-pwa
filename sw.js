'use strict';
const scope = self.registration.scope;
const prefix = 'cena-web::' + scope + '::';
const revision = '20261218-catalogo2';
const key = prefix + revision;
const toURL = (path) => new URL(path, scope).href;
const names = ["Barlow-Bold.woff", "Barlow-LICENSE.txt", "Inter-Bold.woff", "Inter-LICENSE.txt", "Inter-Regular.woff", "bridge.js", "demo-blender.svg", "demo-dragon.svg", "icons/apple-touch-icon.png", "icons/cena-icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "index.html", "intro.css", "intro.js", "manifest.webmanifest", "mark.svg", "profiles.css", "pwa.css", "pwa.js", "trailer.css", "ui.css", "ui.js", "vendor/hls.js-LICENSE.txt", "vendor/hls.min.js", "web-player.css", "web-player.js"];
const files = new Set(names.flatMap(name => /\.(js|css)$/.test(name) ?
  [toURL(name), toURL(name + '?v=' + revision)] : [toURL(name)]));
const index = toURL('index.html');

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(key);
    await cache.addAll([...files].map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(prefix) && k !== key).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const r = event.request;
  if (r.method !== 'GET' || r.headers.has('range') || !r.url.startsWith(scope)) return;
  const url = new URL(r.url);
  if (r.mode === 'navigate' && (url.pathname === new URL(scope).pathname || url.pathname === new URL(index).pathname)) {
    event.respondWith((async () => {
      try {
        const response = await fetch(r, {cache:'no-cache'});
        if (response.ok) return response;
      } catch (_) {}
      return (await (await caches.open(key)).match(index)) || Response.error();
    })());
  } else if (files.has(url.href)) {
    event.respondWith(caches.open(key).then(async cache => (await cache.match(r)) || fetch(r)));
  }
});

self.addEventListener('message', event => {
  if (event.data === 'CENA_RELEASE' && event.ports[0]) event.ports[0].postMessage(revision);
});
