import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setupChat } from '../public/app/chat.js';
import { E4 } from '../public/app/e4/model.js';
const PHONE_BYTES = E4.bytes;

const html = await readFile(new URL('../public/app/index.html', import.meta.url), 'utf8');
const key = 'afrilearn-e4-preference-v1';
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
async function harness({ downloaded = false, available = true, offlineReady = true, storage = new Map(), hardware = { userAgent: 'iPhone' } } = {}) {
  class Element {
    constructor() { this.value = ''; this.hidden = false; this.disabled = false; this.children = []; this.style = {}; this.dataset = {}; this.attributes = {}; this.events = {}; const classes = new Set(); this.classList = { toggle: (value, enabled) => enabled ? classes.add(value) : classes.delete(value) }; }
    addEventListener(type, fn) { this.events[type] = fn; }
    setAttribute(name, value) { this.attributes[name] = value; }
    querySelectorAll(selector) { return selector === '.message' ? this.children.filter(child => child.className?.includes('message')) : []; }
    replaceChildren() { this.children = []; }
    append(element) { element.parent = this; this.children.push(element); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    focus() { this.focused = true; }
  }
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, new Element()]));
  const $ = id => { assert.ok(nodes.has(id), 'Missing AI control: ' + id); return nodes.get(id); };
  $('model-revision').value = 'main'; $('model-dtype').value = 'q4'; $('engine').value = 'auto'; $('view-settings').hidden = true;
  const listeners = new Map(), workers = [], timers = new Map(), clock = { value: 1000 };
  let timerId = 0;
  const files = { downloaded, available, offlineReady, savedBytes: downloaded ? PHONE_BYTES : 0 };
  const document = { getElementById: $, createElement: () => new Element(), addEventListener: (type, fn) => listeners.set(type, fn), dispatchEvent: event => listeners.get(event.type)?.(event) };
  class Worker {
    constructor(url) { this.url = url; this.messages = []; workers.push(this); }
    postMessage(message) { this.messages.push(message); }
    terminate() { this.terminated = true; }
  }
  const window = { localStorage: { getItem: name => storage.get(name), setItem: (name, value) => storage.set(name, value) }, AfriView(name) { this.view = name; $('view-settings').hidden = name !== 'settings'; } };
  const controller = setupChat({ window, document, navigator: hardware, Worker, inspectFiles: async () => ({ ...files }), saveOffline: async () => { files.offlineReady = true; }, now: () => clock.value, timers: { setInterval: fn => { const id = ++timerId; timers.set(id, fn); return id; }, clearInterval: id => timers.delete(id) } });
  await controller.initialized;
  return { $, files, workers, timers, storage, window, clock, enter: async () => { document.dispatchEvent(new Event('afri-session-enter')); await settle(); }, emit: async (worker, data) => { worker.onmessage({ data }); await settle(); }, send: async text => { $('prompt').value = text; await $('chat-form').onsubmit({ preventDefault() {} }); } };
}

test('mobile has one setup button, no advanced choices, and Send opens setup instead of blocking', async () => {
  const app = await harness();
  assert.equal(app.$('desktop-ai-options').hidden, true);
  assert.equal(app.$('model-choice').value, 'phone');
  assert.match(app.$('enable-ai').textContent, /Download for offline/);
  assert.match(app.$('ai-storage-status').textContent, /Not downloaded/);
  assert.equal(app.$('send').disabled, false);
  await app.send('Hello');
  assert.equal(app.window.view, 'settings');
  assert.equal(app.$('prompt').value, 'Hello');
  assert.equal(app.workers.length, 0, 'Sending must not silently download a model.');
  assert.match(app.$('chat-status').textContent, /Your message is kept/);
});

test('one tap downloads, confirms saved files, starts AI and sends the kept question only after readiness', async () => {
  const app = await harness(); await app.send('Hello');
  await app.$('enable-ai').onclick();
  const download = app.workers[0];
  assert.equal(download.url, './download-worker.js');
  await app.emit(download, { type: 'download-progress', percent: 50, downloadedBytes: PHONE_BYTES / 2 });
  assert.equal(app.$('ai-download-progress').value, 50);
  app.files.downloaded = true; app.files.savedBytes = PHONE_BYTES;
  await app.emit(download, { type: 'downloaded' });
  assert.equal(download.terminated, true);
  const runtime = app.workers[1];
  assert.equal(runtime.url, './chat-worker.js');
  assert.equal(runtime.messages[0].cachedOnly, true);
  assert.match(app.$('ai-state-label').textContent, /starting AI/);
  assert.equal(runtime.messages.length, 1, 'A question must wait for model readiness.');
  await app.emit(runtime, { type: 'ready', device: 'CPU' });
  assert.equal(runtime.messages[1].type, 'ask');
  assert.equal(runtime.messages[1].history[0].content, 'Hello');
  await app.emit(runtime, { type: 'token', text: 'Hel' });
  await app.emit(runtime, { type: 'token', text: 'lo.' });
  assert.match(app.$('messages').children.at(-1).textContent, /Hello/);
  await app.emit(runtime, { type: 'answer', text: 'Hello.' });
  assert.equal(app.$('send').disabled, false);
  assert.equal(app.$('ai-state-label').textContent, 'Ready to chat');
  assert.match(app.$('ai-storage-status').textContent, /AI model: saved. Offline app: saved/);
});

test('a downloaded AI starts from Send without creating a download worker', async () => {
  const app = await harness({ downloaded: true });
  assert.equal(app.$('enable-ai').textContent, 'Start AI');
  await app.send('Hello');
  assert.equal(app.workers.length, 1);
  assert.equal(app.workers[0].url, './chat-worker.js');
  assert.equal(app.workers[0].messages[0].cachedOnly, true);
});

test('streaming replaces the previous formatted answer instead of repeating every token', async () => {
  const app = await harness({ downloaded: true });
  app.window.AfriFormat = { render: (element, text) => element.append({ textContent: text }) };
  await app.send('Hello');
  await app.emit(app.workers[0], { type: 'ready', device: 'CPU' });
  await app.emit(app.workers[0], { type: 'token', text: 'Hel' });
  await app.emit(app.workers[0], { type: 'token', text: 'lo.' });
  await app.emit(app.workers[0], { type: 'answer', text: 'Hello.' });
  const answer = app.$('messages').children.at(-1);
  assert.deepEqual(answer.children.map(child => child.textContent), ['Hello.']);
});

test('interrupted startup cannot auto-retry or redownload; Ready can restore only while saved files exist', async () => {
  const storage = new Map(), first = await harness({ downloaded: true, storage });
  await first.$('enable-ai').onclick();
  assert.equal(JSON.parse(storage.get(key)).phase, 'starting');
  const interrupted = await harness({ downloaded: true, storage }); await interrupted.enter();
  assert.equal(interrupted.workers.length, 0);
  assert.match(interrupted.$('ai-status').textContent, /interrupted/);
  await first.emit(first.workers[0], { type: 'ready', device: 'CPU' });
  const refreshed = await harness({ downloaded: true, storage }); await refreshed.enter();
  assert.equal(refreshed.workers[0].url, './chat-worker.js');
  const evicted = await harness({ downloaded: false, storage }); await evicted.enter();
  assert.equal(evicted.workers.length, 0, 'Storage eviction must not trigger another automatic download.');
  assert.match(evicted.$('enable-ai').textContent, /Download for offline/);
});

test('cancellation and stale workers cannot mark AI ready', async () => {
  const app = await harness({ downloaded: true });
  await app.$('enable-ai').onclick(); const old = app.workers[0];
  app.$('cancel-ai').onclick(); await settle();
  await app.$('enable-ai').onclick();
  await app.emit(old, { type: 'ready', device: 'CPU' });
  assert.notEqual(app.$('ai-state-label').textContent, 'Ready to chat');
  await app.emit(app.workers[1], { type: 'ready', device: 'CPU' });
  assert.equal(app.$('ai-state-label').textContent, 'Ready to chat');
});

test('a stalled reply releases Send and keeps the draft and saved model', async () => {
  const app = await harness({ downloaded: true }); await app.send('Hello');
  await app.emit(app.workers[0], { type: 'ready', device: 'CPU' });
  assert.equal(app.$('send').disabled, true);
  app.clock.value += 180001;
  for (const fn of [...app.timers.values()]) fn();
  await settle();
  assert.equal(app.$('send').disabled, false);
  assert.equal(app.$('prompt').value, 'Hello');
  assert.match(app.$('ai-storage-status').textContent, /AI model: saved/);
  assert.match(app.$('chat-status').textContent, /did not answer in time/);
});

test('a saved model is not treated as an offline installation when the engine is missing', async () => {
  const app = await harness({ downloaded: true, offlineReady: false });
  assert.equal(app.$('enable-ai').textContent, 'Finish offline setup');
  assert.match(app.$('ai-storage-status').textContent, /Offline app: not saved yet/);
  await app.send('Hello');
  assert.equal(app.workers.length, 0, 'Do not start a runtime that still requires network resources.');
  await app.$('enable-ai').onclick();
  assert.equal(app.workers.length, 1);
  assert.equal(app.workers[0].url, './chat-worker.js', 'Finishing the engine must reuse the model.');
});

test('unavailable storage gives a clear error without downloading files', async () => {
  const app = await harness({ available: false });
  await app.$('enable-ai').onclick();
  assert.equal(app.workers.length, 0);
  assert.match(app.$('ai-status').textContent, /Cannot access website storage/);
  assert.equal(app.$('enable-ai').textContent, 'Check device storage');
});
