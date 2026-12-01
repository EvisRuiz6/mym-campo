const CACHE = 'mym-campo-shell-v81';
const WEB_VERSION = 74;
const SHELL = ['./', './index.html', './config.js', './app.css?v=31', './app.js?v=74', './excel-export.js?v=3', './vendor/exceljs-4.4.0.min.js', './manifest.json', './icon.svg', './brand-lockup.svg'];
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'GET_WEB_VERSION' && event.ports[0]) {
    event.ports[0].postMessage({ webVersion: WEB_VERSION });
  }
});
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === new URL('./version.json', self.location).pathname) return;
  if (url.pathname === new URL('./config.js', self.location).pathname) {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, response.clone()));
      return response;
    }).catch(() => caches.match(event.request).then(cached => cached || caches.match('./index.html'))));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    const copy = response.clone(); caches.open(CACHE).then(cache => cache.put(event.request, copy)); return response;
  }).catch(() => caches.match('./index.html'))));
});
