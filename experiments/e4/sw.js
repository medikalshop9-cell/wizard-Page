const CACHE='afrilearn-e4-validation-2';
const ASSETS=['./','./index.html','./style.css','./app.js','./model.js','./storage.js','./store-worker.js','./engine.js','./vendor/wllama.js','./vendor/wllama-compat.wasm','./vendor/sha256.js','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);url.search='';url.hash='';
  if(event.request.method!=='GET'||!ASSETS.some(path=>new URL(path,self.registration.scope).href===url.href))return;
  event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(url.href))||fetch(event.request)));
});
