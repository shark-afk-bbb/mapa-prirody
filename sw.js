// Service worker: aplikace funguje i bez signálu (mapové podklady a výskyty ale potřebují internet).
// Po každé úpravě souborů zvyš číslo verze, aby si telefon stáhl novou verzi.
const VERSION = 'mapa-v21';
// app.js?v= v index.html měň spolu s číslem verze, jinak prohlížeč může k novému vzhledu vzít starý kód
const PHOTOS = 'fotky-v1';   // fotky z Wikipedie, aby byly vidět i bez signálu
const SHELL = ['./', 'index.html', 'app.js', 'config.js', 'samples.json', 'manifest.webmanifest',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/supabase.js', 'vendor/images/layers.png', 'vendor/images/layers-2x.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, {cache:'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== PHOTOS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method === 'GET' && ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(url.hostname)) {
    e.respondWith(caches.open(PHOTOS).then(c => c.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // mapy, GBIF, Supabase jdou přímo na internet
  // nejdřív síť (ať máš vždy nejnovější verzi), bez signálu uložená kopie
  e.respondWith(
    fetch(e.request, {cache:'no-cache'}).then(r => {
      const copy = r.clone();
      caches.open(VERSION).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request, {ignoreSearch:true}).then(r => r || caches.match('index.html')))
  );
});
