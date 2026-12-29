// Offline support. The page: network first, saved copy when offline. Static files: saved copy first.
const CACHE = 'fogvision-{{ version }}';
const ASSETS = {{ assets|safe }};
const AI_CACHE = 'fogvision-ai';
const AI_ASSETS = {{ ai_assets|safe }};

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key !== AI_CACHE).map((key) => caches.delete(key))))
      .then(() => caches.open(AI_CACHE))
      .then((cache) => cache.keys().then((saved) => Promise.all(
        saved.filter((request) => !AI_ASSETS.includes(new URL(request.url).pathname)).map((request) => cache.delete(request)))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(fetch(request).catch(() => caches.match('/', { cacheName: CACHE })));
  } else if (AI_ASSETS.includes(url.pathname)) {
    event.respondWith(caches.open(AI_CACHE).then((cache) => cache.match(request).then((hit) => hit || fetch(request).then((response) => {
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return response;
    }))));
  } else if (ASSETS.includes(url.pathname) && url.pathname !== '/') {
    event.respondWith(caches.match(request, { cacheName: CACHE }).then((hit) => hit || fetch(request)));
  }
});
