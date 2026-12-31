// Minimal service worker so browsers offer PWA install ("Add to Home Screen / Install App")
// Always passes API and page requests through to the network to avoid stale data.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // Network pass-through
});
