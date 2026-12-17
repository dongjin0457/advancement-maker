// 웹앱이 인터넷 없이도 열리게 해 주는 일꾼.
// 인터넷이 되면 항상 최신 파일을 받아 오고(받은 것은 보관), 안 되면 보관해 둔 것으로 연다.
const CACHE = 'advmaker-v19';
const FILES = [
  './',
  'index.html',
  'style.css',
  'js/ids.js',
  'js/presets.js',
  'js/schema.js',
  'js/schema-tools.js', 'js/nbt.js', 'js/extra.js',
  'js/model.js',
  'js/zip.js',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    // 브라우저가 보관해 둔 옛 파일을 쓰지 않고, 매번 서버에 바뀌었는지 물어본다.
    fetch(request, { cache: 'no-cache' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))));
});
