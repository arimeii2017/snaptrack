// SnapTrack service worker.
// App shell (pages, HTML, JS, manifest, icons): network-first, so a new version shows up as soon as it is live;
// falls back to the cached copy when offline.
// Apps Script API GETs: network-first, falling back to the last good copy when offline.
// POSTs (saves, edits, deletes, Ask Grokito) are never intercepted or cached.
// Updates: a new version installs and then WAITS. A fresh load (e.g. native pull-down refresh) applies a waiting version automatically; mid-session the page shows a "Pull down to update ✨" hint;
// tapping it sends {type:'SKIP_WAITING'} and the new worker takes over. Only the very first install
// (no active worker yet) activates right away.
const VERSION = 'snaptrack-v10';
const SHELL_CACHE = VERSION + '-shell';
const API_CACHE = VERSION + '-api';
const CDN_CACHE = VERSION + '-cdn';
const SHELL = [
  './', './index.html', './api.js', './pwa.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon-32.png'
];
const API_HOSTS = ['script.google.com', 'script.googleusercontent.com'];
const CDN_HOSTS = ['cdn.jsdelivr.net'];

self.addEventListener('install', event => {
  // Fetch fresh copies (bypass the browser HTTP cache) so the offline copy matches this version.
  const fresh = SHELL.map(u => new Request(u, { cache: 'reload' }));
  event.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(fresh)).then(() => {
    if (!self.registration.active) return self.skipWaiting();   // very first install only
  }));
});

self.addEventListener('message', event => {
  const data = event.data;
  if (data && (data.type === 'SKIP_WAITING' || data === 'SKIP_WAITING')) self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => !k.startsWith(VERSION + '-')).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function offlineJson() {
  return new Response(JSON.stringify({ ok: false, error: 'You are offline' }),
    { status: 503, headers: { 'Content-Type': 'application/json' } });
}

// Network-first: try the network (revalidating with the server), store a good copy, fall back to cache offline.
function networkFirst(req, cacheKey) {
  return fetch(req, { cache: 'no-cache' }).then(res => {
    if (res && res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then(c => c.put(cacheKey, copy)); }
    return res;
  }).catch(() => caches.open(SHELL_CACHE).then(c => c.match(cacheKey, { ignoreSearch: true })).then(hit =>
    hit || (cacheKey === './index.html' ? caches.open(SHELL_CACHE).then(c => c.match('./')) : undefined)
  ).then(hit => hit || new Response('You are offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })));
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;            // never touch POSTs
  const url = new URL(req.url);

  if (API_HOSTS.includes(url.hostname)) {      // network-first for API reads
    event.respondWith(
      fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(API_CACHE).then(c => c.put(req.url, copy)); }
        return res;
      }).catch(() => caches.match(req.url, { cacheName: API_CACHE }).then(hit => hit || offlineJson()))
    );
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {      // OCR library: cache-first
    event.respondWith(caches.open(CDN_CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone());
      return res;
    }))));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {               // any page load inside the scope gets the shell, fresh if online
    event.respondWith(networkFirst(req, './index.html'));
    return;
  }

  event.respondWith(networkFirst(req, req));   // app shell files: network-first, offline fallback
});
