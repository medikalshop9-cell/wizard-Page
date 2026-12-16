import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import '../public/app/offline-manifest.js';
import { inspectOfflineShell, prepareOffline } from '../public/app/offline.js';

const manifest = globalThis.AfriOffline;
const base = new URL('https://offline-test.invalid/app/');
const sources = await Promise.all(['offline-manifest.js', 'sw.js'].map(file => readFile(new URL('../public/app/' + file, import.meta.url), 'utf8')));
function store() {
  const entries = new Map();
  const cache = { match: async key => entries.get(String(key))?.clone(), put: async (key, response) => entries.set(String(key), response) };
  return { entries, cache, caches: { open: async () => cache, keys: async () => [manifest.cache, 'transformers-cache', 'afrilearn-pilot-old'], delete: async key => { assert.equal(key, 'afrilearn-pilot-old'); } } };
}

test('offline readiness includes the engine, WASM and every app dependency', async () => {
  const storage = store();
  for (const asset of manifest.assets) storage.entries.set(new URL(asset, base).href, new Response('saved'));
  assert.equal(await inspectOfflineShell(storage.caches, base), true);
  storage.entries.delete(new URL('./vendor/phone/ort-wasm-simd-threaded.wasm', base).href);
  assert.equal(await inspectOfflineShell(storage.caches, base), false);
  const worker = await readFile(new URL('../public/app/chat-worker.js', import.meta.url), 'utf8');
  assert.match(worker, /phoneModel\s*\?await import\('\.\/vendor\/phone\/transformers.web.min.js'\)/);
  const engine = await readFile(new URL('../public/app/vendor/phone/transformers.web.min.js', import.meta.url), 'utf8');
  assert.equal(engine.match(/from"\.\/ort\.wasm\.min\.mjs"/g)?.length, 2, 'The engine must not import bare/CDN runtime packages.');
});

test('installed app reopens and loads the whole local runtime when all network requests fail', async () => {
  const storage = store(), handlers = {}, requested = [];
  for (const asset of manifest.assets) storage.entries.set(new URL(asset, base).href, new Response('saved ' + asset));
  const self = { registration: { scope: base.href }, clients: { claim: async () => {} }, addEventListener: (name, fn) => { handlers[name] = fn; } };
  const context = vm.createContext({ self, URL, Request, Response, Set, caches: storage.caches,
    fetch: request => { requested.push(request.url); throw Error('Network is disconnected'); } });
  context.globalThis = self;
  context.importScripts = () => vm.runInContext(sources[0], context);
  vm.runInContext(sources[1], context);
  for (const asset of manifest.assets) {
    const url = new URL(asset, base); if (asset === './') url.search = '?source=homescreen';
    let result;
    handlers.fetch({ request: new Request(url), respondWith: promise => { result = promise; } });
    const response = await result;
    assert.equal(response.status, 200, 'Offline dependency unavailable: ' + asset);
    assert.equal(await response.text(), 'saved ' + asset);
  }
  assert.deepEqual(requested, [], 'A saved core resource must never wait for the network.');
  let activation;
  handlers.activate({ waitUntil: promise => { activation = promise; } });
  await activation; // The assertion in caches.delete also protects saved models.
});

test('offline installation reports a missing service worker rather than claiming readiness', async () => {
  await assert.rejects(prepareOffline({ serviceWorker: null }), /Offline installation is unavailable/);
});

test('the active worker identifies its offline package version for the setup handshake', async () => {
  const self = { registration: { scope: base.href }, addEventListener: (type, fn) => { handlers[type] = fn; } }, handlers = {};
  const context = vm.createContext({ self, URL, Set }); context.globalThis = self;
  context.importScripts = () => vm.runInContext(sources[0], context);
  vm.runInContext(sources[1], context);
  let reply;
  handlers.message({ data: { type: 'offline-version' }, ports: [{ postMessage: value => { reply = value; } }] });
  assert.equal(reply.version, manifest.version);
});
