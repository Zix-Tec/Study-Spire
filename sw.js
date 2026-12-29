const CACHE = 'zix-note-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// পেজ সবসময় সার্ভার থেকে যাচাই করে আনবে, ইন্টারনেট না থাকলে জমা কপি দেখাবে
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request.url, { cache: 'no-cache' });
      if (res.redirected) return Response.redirect(res.url);
      if (res.ok) {
        const copy = res.clone();
        e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy)));
      }
      return res;
    } catch (err) {
      return (await caches.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
