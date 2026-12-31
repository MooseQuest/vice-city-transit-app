// SPDX-License-Identifier: MIT
// Offline support: cache the app shell on install, then serve cache-first for
// same-origin static assets (including PDF maps once opened) and network-first
// for navigations. Never caches cross-origin requests (analytics, monitoring).
// Only keeps answers of the right kind: right after a deploy a server can
// answer a missing script with a page, and caching that would break the app.
// v2 drops anything v1 may have kept that way; v3 drops a start page that
// v2 could have taken from another page on the site; v4 starts the map tiles
// (versioned in their URLs) afresh.
const VERSION = 'vct-v4';

/** A response worth keeping for this path: OK, and not a page where a file was asked for. */
function keepable(res, path) {
  if (!res.ok) return false;
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (/\.m?js$/.test(path)) return type.includes('javascript');
  if (/\.css$/.test(path)) return type.includes('text/css');
  if (/\.pdf$/.test(path)) return type.includes('application/pdf');
  if (/\.json$/.test(path)) return type.includes('json');
  if (/\.webp$/.test(path)) return type.includes('image/webp');
  return !type.includes('text/html');
}
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // only the start page itself is the offline shell: another page on the
          // site (a 404 page, a host page) must not replace it
          if (url.pathname === '/' && res.ok && (res.headers.get('content-type') || '').includes('text/html')) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }
  if (/^\/(assets|maps|basemap|tiles)\/|\.(png|svg|webmanifest)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (keepable(res, url.pathname)) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
