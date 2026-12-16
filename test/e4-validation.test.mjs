import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';
import { E4, ASSETS } from '../experiments/e4/model.js';
import { SafariCompatE4, LOAD } from '../experiments/e4/engine.js';
const source = await readFile(new URL('../experiments/e4/store-worker.js', import.meta.url), 'utf8');
const storage = await readFile(new URL('../experiments/e4/storage.js', import.meta.url), 'utf8');
const bytes = Buffer.from('original'), hash = value => createHash('sha256').update(value).digest('hex');

function harness(initial = Buffer.alloc(0), download = bytes) {
  const rows = new Map(), messages = [], requests = [];
  const expected = { file: 'E4.gguf', bytes: bytes.length, sha256: hash(bytes) };
  function handle(name, create) {
    if (!rows.has(name)) { if (!create) throw Error('Not found'); rows.set(name, { bytes: Buffer.alloc(0), modified: 1 }); }
    const row = rows.get(name);
    return {
      getFile: async () => new File([row.bytes], name, { lastModified: row.modified }),
      createSyncAccessHandle: async () => ({
        truncate(size) { row.bytes = row.bytes.subarray(0, size); row.modified++; },
        write(value, { at = 0 } = {}) { const result = Buffer.alloc(Math.max(row.bytes.length, at + value.byteLength)); row.bytes.copy(result); Buffer.from(value).copy(result, at); row.bytes = result; row.modified++; return value.byteLength; },
        flush() {}, close() {},
      }),
    };
  }
  rows.set(expected.file, { bytes: initial, modified: 1 });
  const directory = { getFileHandle: async (name, options) => handle(name, options?.create) };
  const navigator = { storage: { getDirectory: async () => ({ getDirectoryHandle: async () => directory }) } };
  const self = { location: { href: 'https://e4.invalid/store-worker.js' }, postMessage: message => messages.push(message),
    hashwasm: { createSHA256: async () => { let state; return { init: () => { state = createHash('sha256'); }, update: chunk => state.update(chunk), digest: () => state.digest('hex') }; } } };
  const fetcher = async (url, options) => {
    requests.push({ url: String(url), options });
    const offset = Number(options.headers.Range?.match(/bytes=(\d+)-/)?.[1] || 0);
    return new Response(download.subarray(offset), { status: offset ? 206 : 200, headers: offset ? { 'content-range': 'bytes ' + offset + '-' + (bytes.length - 1) + '/' + bytes.length } : {} });
  };
  const context = vm.createContext({ self, navigator, E4: expected, File, Blob, TextEncoder, TextDecoder, URL, Date, fetch: fetcher });
  vm.runInContext(storage.replace(/^import .*;$/gm, '').replace(/export /g, ''), context);
  vm.runInContext(source.replace(/^import .*;$/gm, ''), context);
  return { rows, messages, requests, expected, send: data => self.onmessage({ data }), inspect: () => context.inspect() };
}

test('the E4 test uses the original export identity and a local Safari compatibility runtime', () => {
  assert.equal(E4.bytes, 4683073472);
  assert.equal(E4.sha256, '982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11');
  const engine = Object.create(SafariCompatE4.prototype), resources = engine.getWorkerResources();
  assert.equal(resources.compat, true);
  assert.equal(resources.noWebGPU, true);
  assert.ok(resources.wasmPath.endsWith('/vendor/wllama-compat.wasm'));
  assert.equal(LOAD.n_threads, 2); assert.equal(LOAD.n_gpu_layers, 0);
});
test('the whole engine and shell are present, without caching a multi-gigabyte model in the service worker', async () => {
  assert.ok(!ASSETS.includes('./model.gguf'));
  assert.ok(ASSETS.includes('./vendor/wllama-compat.wasm'));
  for (const asset of ASSETS) { const target = new URL('../experiments/e4/' + (asset === './' ? 'index.html' : asset.slice(2)), import.meta.url); assert.ok((await stat(target)).isFile(), asset); }
});
test('Vercel isolates both the exact E4 navigation URL and nested engine files', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  for (const source of ['/e4-test/', '/e4-test/:path*']) {
    const headers = Object.fromEntries(config.headers.find(rule => rule.source === source)?.headers.map(({key,value}) => [key,value]) || []);
    assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin', source);
    assert.equal(headers['Cross-Origin-Embedder-Policy'], 'require-corp', source);
  }
});
test('a verified E4 download is reused without a second network request', async () => {
  const browser = harness(); await browser.send({ type: 'download' });
  assert.equal(browser.messages.at(-1).type, 'saved');
  assert.equal((await browser.inspect()).verified, true);
  await browser.send({ type: 'download' });
  assert.equal(browser.messages.at(-1).reused, true);
  assert.equal(browser.requests.length, 1);
});
test('an interrupted E4 transfer resumes at the saved offset and verifies the complete bytes', async () => {
  const browser = harness(bytes.subarray(0, 4)); await browser.send({ type: 'download' });
  assert.equal(browser.requests[0].options.headers.Range, 'bytes=4-');
  assert.equal(browser.messages.at(-1).type, 'saved');
  assert.equal((await browser.inspect()).verified, true);
});
test('a different model of the same byte length is rejected by its full hash', async () => {
  const browser = harness(Buffer.alloc(0), Buffer.from('impostor')); await browser.send({ type: 'download' });
  assert.equal(browser.messages.at(-1).type, 'error');
  assert.match(browser.messages.at(-1).text, /SHA-256 mismatch/);
  assert.equal((await browser.inspect()).verified, false);
});
test('a receipt is not sufficient if the saved model has changed', async () => {
  const browser = harness(); await browser.send({ type: 'download' });
  browser.rows.get(browser.expected.file).modified++;
  assert.equal((await browser.inspect()).verified, false);
});
test('a complete file rejected by its hash is downloaded again on retry', async () => {
  const browser = harness(Buffer.from('impostor'));
  await browser.send({ type: 'download' });
  assert.equal(browser.messages.at(-1).type, 'error');
  assert.equal(browser.requests.length, 0);
  await browser.send({ type: 'download' });
  assert.equal(browser.requests.length, 1);
  assert.equal((await browser.inspect()).verified, true);
});
test('a truncated transfer cannot create an E4 verification receipt', async () => {
  const browser = harness(Buffer.alloc(0), bytes.subarray(0, 4)); await browser.send({ type: 'download' });
  assert.equal(browser.messages.at(-1).type, 'error');
  assert.match(browser.messages.at(-1).text, /interrupted/);
  assert.equal((await browser.inspect()).verified, false);
});
