// MD Editor service worker. The version and file list are filled in by a plugin in vite.config.ts.
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const CACHE = `mdeditor-${VERSION}`
const RUNTIME = 'mdeditor-runtime' // pdf.js resources (fonts, cmaps), cached as needed

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', ...PRECACHE])))
})

// A new version activates once all windows of the old one are closed: otherwise an open page
// would not find its old chunks, which the build has already removed.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mdeditor-') && k !== CACHE && k !== RUNTIME).map((k) => caches.delete(k)))),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin) return

  // the page: server first (fresh version), from the cache when there is no server
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put('/', res.clone()))
          return res
        })
        .catch(() => caches.match('/', { ignoreVary: true })),
    )
    return
  }

  const cacheName = url.pathname.startsWith('/pdfjs/') ? RUNTIME : CACHE
  event.respondWith(
    // ignoreVary: the server sends "Vary: Origin" and modules are requested with Origin, but the cache without
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) caches.open(cacheName).then((c) => c.put(req, res.clone()))
          return res
        }),
    ),
  )
})
