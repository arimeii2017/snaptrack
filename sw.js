// SnapTrack service worker.
// App shell: cache-first (opens instantly and offline), refreshed in the background.
// Apps Script API GETs: network-first, falling back to the last good copy when offline.
// POSTs (saves, edits, deletes, Ask Grokito) are never intercepted or cached.
const VERSION = 'snaptrack-v1';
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
  event.waitUntil(caches.open(SHELL_CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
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

  if (req.mode === 'navigate') {               // any page load inside the scope gets the shell
    event.respondWith(caches.match('./index.html').then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then(c => c.put('./index.html', copy)); }
        return res;
      });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    }));
    return;
  }

  event.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
    const net = fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(SHELL_CACHE).then(c => c.put(req, copy)); }
      return res;
    });
    if (hit) { net.catch(() => {}); return hit; }
    return net;
  }));
});
