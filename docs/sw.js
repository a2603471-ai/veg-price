// 離線快取：網頁檔案存在手機裡，沒網路也能打開。
// 改版時把 CACHE 的版本號 +1，手機下次打開會在背景換新，再下一次打開就是新版。
const CACHE = 'veg-v2';
const ASSETS = [
  './',
  './index.html',
  './style.css?v=2',
  './config.js?v=2',
  './store.js?v=2',
  './ui.js?v=2',
  './history.js?v=2',
  './app.js?v=2',
  './manifest.webmanifest',
  './icon.svg',
  './icon-180.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// 只快取上面清單裡的網頁檔案；資料請求（送去 GAS）一律不經過快取
const ASSET_URLS = new Set(ASSETS.map(function (a) { return new URL(a, self.registration.scope).href; }));

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.mode !== 'navigate' && !ASSET_URLS.has(req.url)) return;
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: req.mode === 'navigate' }).then(function (hit) {
        const net = fetch(req).then(function (res) {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(function () { return hit; });
        return hit || net;
      });
    })
  );
});
