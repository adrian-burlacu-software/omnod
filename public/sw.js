// Omnod service worker: present only so the app can be installed. It caches nothing:
// every request goes to the network, so a rebuild is never served stale and offline shows
// the app's own connection bar.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  event.respondWith(fetch(event.request))
})
