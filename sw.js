// Creative Playground service worker
// Precaches the entire app shell so every activity works with no connection.
// Bump CACHE_VERSION whenever you change any precached file - app.js,
// styles.css, index.html, the manifest, the icons or the font.
// Open pages then show a "A new version is ready / Reload" prompt rather than
// waiting for the next cold start.

const CACHE_VERSION = 'cp-v5';

// Without every one of these the app does not run offline, so a failure to
// cache any of them must fail the install rather than leave a half-cached
// version behind that says "Ready to play offline" and then breaks.
const CORE_ASSETS = [
    './',
    'index.html',
    'app.js',
    'styles.css',
    'vendor/react.js',
    'vendor/react-dom.js'
];

// Nice to have offline, but their absence breaks nothing: the font falls back
// to a system face, and the icons only matter at install time, which needs a
// connection anyway.
const OPTIONAL_ASSETS = [
    'manifest.json',
    'fonts/fredoka.woff2',
    'icon-192.png',
    'icon-512.png',
    'icon-maskable-512.png',
    'apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_VERSION).then((cache) => {
            // `cache: 'reload'` bypasses the HTTP cache, so a precache always
            // stores the version on the server rather than a stale local copy.
            const core = CORE_ASSETS.map((url) =>
                cache.add(new Request(url, { cache: 'reload' }))
            );
            const optional = OPTIONAL_ASSETS.map((url) =>
                cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
            );
            return Promise.all(core.concat(optional));
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return; // never intercept third-party requests

    // Navigations: serve the cached shell so a cold start with no signal still opens.
    if (req.mode === 'navigate') {
        event.respondWith(
            caches.match('index.html').then((cached) => cached || fetch(req))
        );
        return;
    }

    // Everything else: cache-first, then network, then cache the fresh copy.
    event.respondWith(
        caches.match(req).then((cached) => {
            if (cached) return cached;
            return fetch(req).then((res) => {
                if (res && res.status === 200 && res.type === 'basic') {
                    const copy = res.clone();
                    caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
                }
                return res;
            }).catch(() => cached);
        })
    );
});
