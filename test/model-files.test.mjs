import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadPhoneFiles, inspectPhoneFiles, fileUrl } from '../public/app/model-files.js';

const files = [{ path: 'config.json', size: 3 }, { path: 'onnx/model_quantized.onnx', size: 5 }];
function storage() {
  const entries = new Map();
  const cache = {
    match: async key => entries.get(key)?.clone(),
    put: async (key, response) => { const bytes = await response.arrayBuffer(); entries.set(key, new Response(bytes, { headers: response.headers })); },
  };
  return { entries, cacheStorage: { open: async () => cache } };
}
test('download state is based on actual cache entries and rejects wrong file lengths', async () => {
  const store = storage();
  assert.equal((await inspectPhoneFiles(store.cacheStorage, files)).downloaded, false);
  store.entries.set(fileUrl(files[0]), new Response('abc', { headers: { 'content-length': '3' } }));
  store.entries.set(fileUrl(files[1]), new Response('wrong', { headers: { 'content-length': '6' } }));
  const partial = await inspectPhoneFiles(store.cacheStorage, files);
  assert.equal(partial.downloaded, false); assert.equal(partial.savedBytes, 3);
});

test('download streams to storage, reuses completed files, and reaches 100 only after cache confirmation', async () => {
  const store = storage(), requested = [], progress = [];
  store.entries.set(fileUrl(files[0]), new Response('abc', { headers: { 'content-length': '3' } }));
  const fetcher = async url => {
    requested.push(url);
    const response = new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1,2])); controller.enqueue(new Uint8Array([3,4,5])); controller.close(); } }));
    response.arrayBuffer = () => { throw new Error('Incoming downloads must not be buffered in JavaScript.'); };
    return response;
  };
  const complete = await downloadPhoneFiles({ cacheStorage: store.cacheStorage, fetcher, files, report: event => progress.push(event) });
  assert.deepEqual(requested, [fileUrl(files[1])]);
  assert.equal(complete.downloaded, true);
  assert.equal(progress.at(-1).percent, 100);
  assert.ok(progress.slice(0, -1).every(event => event.percent < 100));
  requested.length = 0;
  await downloadPhoneFiles({ cacheStorage: store.cacheStorage, fetcher, files });
  assert.equal(requested.length, 0, 'A complete model must not download again.');
});

test('a truncated stream cannot be marked downloaded or committed as a complete file', async () => {
  const store = storage(), progress = [];
  await assert.rejects(downloadPhoneFiles({ cacheStorage: store.cacheStorage, files, fetcher: async () => new Response('x'), report: event => progress.push(event) }), /incomplete/);
  assert.equal(store.entries.size, 0);
  assert.ok(progress.every(event => event.percent < 100));
  assert.equal((await inspectPhoneFiles(store.cacheStorage, files)).downloaded, false);
});
