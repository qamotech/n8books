/* N8Books service worker — offline-first app shell (v30.7 / FLEET-48) */
const CACHE = 'n8books-v36';
const OCR_CACHE = 'n8books-ocr-v1';
const ASSETS = [
  './',
  './index.html',
  './n8books.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-64.png'
];
/* OCR (receipt scan) assets live on the jsDelivr CDN. They are far too large
   and too numerous (engine + wasm core + English traineddata) to precache
   reliably at install, so they are runtime-cached on first scan instead:
   the first scan needs internet, later scans reuse the cached copies.
   FLEET-48: the install-time warm of the loader script is gone — SW updates
   no longer spend data/battery downloading OCR code nobody asked for. */
const OCR_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com', 'cdn.jsdelivr.com'];
const isOCR = url => OCR_HOSTS.includes(url.hostname) && /tesseract|tessdata/.test(url.pathname + url.search);
/* Versioned static assets (icons, manifest) never change inside a CACHE
   generation, so they are served cache-only — no background revalidation
   fetch on every request. Documents keep stale-while-revalidate below,
   which is the app's update path. */
const STATIC_RE = /\/(icons\/[^/]+|manifest\.webmanifest)$/;
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== OCR_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (isOCR(url)) {
    /* cache-first for OCR assets so receipt scanning works offline after first use */
    e.respondWith(
      caches.open(OCR_CACHE).then(c =>
        c.match(e.request).then(hit => {
          if (hit) return hit;
          return fetch(e.request).then(res => {
            if (res && (res.ok || res.type === 'opaque')) c.put(e.request, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }
  if (url.origin === location.origin && STATIC_RE.test(url.pathname)) {
    e.respondWith(
      caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      }))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok && new URL(e.request.url).origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return res;
      }).catch(() => hit);
      /* offline + uncached navigation: fall back to the cached app shell
         instead of the browser's error page */
      if (hit) return hit;
      if (e.request.mode === 'navigate') return net.then(r => r || caches.match('./index.html'));
      return net;
    })
  );
});
