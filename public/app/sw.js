'use strict';
// Build 15.3: offline phone accounts, saved learning, and online shell update checks.
importScripts('./offline-manifest.js');
const { cache: CACHE, assets: ASSETS } = self.AfriOffline;
const scope = new URL(self.registration.scope);
const appUrls = new Set(ASSETS.map(asset => new URL(asset, scope).href));
self.addEventListener('message', event => {
  if (event.data?.type === 'offline-version') event.ports[0]?.postMessage({ version: self.AfriOffline.version });
});
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // Installation succeeds only after the UI AND the local CPU engine are saved.
  await cache.addAll(ASSETS.map(asset => new Request(new URL(asset, scope), { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.clients.claim();
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith('afrilearn-pilot-') && key !== CACHE).map(key => caches.delete(key)));
  // Keep transformers-cache: it contains the user's already downloaded model.
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== scope.origin) return;
  url.search = ''; url.hash = '';
  if (!appUrls.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(url.href);
    if (saved) return saved;
    // Repair evicted app files while online. Complete installations never make
    // a network request to start the engine or reopen the app.
    const response = await fetch(event.request);
    if (response.ok) await cache.put(url.href, response.clone());
    return response;
  })());
});
