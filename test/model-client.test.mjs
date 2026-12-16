import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [html, optionsSource, chatSource] = await Promise.all(['index.html', 'model-options.js', 'chat.js'].map(file => readFile(new URL('../public/app/' + file, import.meta.url), 'utf8')));
function harness(storage, hardware = {}) {
  class Element {
    constructor() { this.value = ''; this.hidden = false; this.disabled = false; this.children = []; this.style = {}; }
    addEventListener() {} setAttribute() {} querySelectorAll() { return []; }
    replaceChildren() { this.children = []; } append(element) { this.children.push(element); }
    focus() { this.focused = true; }
  }
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, new Element()]));
  const $ = id => { assert.ok(nodes.has(id), 'Missing AI control: ' + id); return nodes.get(id); };
  $('model-revision').value = 'main'; $('model-dtype').value = 'q4'; $('engine').value = 'auto'; $('view-settings').hidden = true;
  const listeners = new Map(), workers = [], timers = new Map();
  const document = { getElementById: $, createElement: () => new Element(), addEventListener: (type, fn) => listeners.set(type, fn), dispatchEvent: event => listeners.get(event.type)?.(event) };
  class Worker {
    constructor() { this.messages = []; workers.push(this); }
    postMessage(message) { this.messages.push(message); } terminate() { this.terminated = true; }
  }
  class Event { constructor(type) { this.type = type; } }
  const window = { localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }, AfriView() {} };
  const context = vm.createContext({ window, document, Worker, Event, console, Date, navigator: hardware, setInterval: fn => { const id = timers.size + 1; timers.set(id, fn); return id; }, clearInterval: id => timers.delete(id) });
  vm.runInContext(optionsSource, context); vm.runInContext(chatSource, context);
  return { $, workers, timers, enter: () => document.dispatchEvent(new Event('afri-session-enter')) };
}
const key = 'afrilearn-ai-preference-v1';
const saved = () => new Map([[key, JSON.stringify({ selection: 'small', id: '', revision: 'main', dtype: 'q4', device: 'auto', resume: true })]]);

test('refresh restores the selected AI and enables Send only after the worker is ready', () => {
  const storage = saved(), app = harness(storage);
  assert.equal(app.$('model-choice').value, 'small');
  assert.equal(app.workers.length, 0);
  app.enter();
  assert.equal(app.workers.length, 1);
  assert.equal(app.workers[0].messages[0].model.id, 'onnx-community/Qwen2.5-0.5B-Instruct');
  assert.equal(app.$('send').disabled, true);
  app.workers[0].onmessage({ data: { type: 'progress', text: 'Files downloaded. Starting AI…' } });
  assert.equal(app.$('send').disabled, true);
  app.workers[0].onmessage({ data: { type: 'ready', device: 'CPU', usedFallback: true } });
  assert.equal(app.$('send').disabled, false);
  assert.equal(app.timers.size, 0);
  const refreshed = harness(storage); refreshed.enter();
  assert.equal(refreshed.workers.length, 1);
  assert.equal(refreshed.workers[0].messages[0].model.device, 'wasm');
  assert.deepEqual([...storage.keys()], [key]);
});

test('cancelled or stale workers cannot falsely enable chat', async () => {
  const app = harness(saved()); app.enter();
  const oldWorker = app.workers[0];
  app.$('cancel-ai').onclick();
  assert.equal(oldWorker.terminated, true);
  assert.equal(app.$('send').disabled, true);
  await app.$('enable-ai').onclick();
  oldWorker.onmessage({ data: { type: 'ready', device: 'GPU' } });
  assert.equal(app.$('send').disabled, true);
  app.workers[1].onmessage({ data: { type: 'ready', device: 'CPU' } });
  assert.equal(app.$('send').disabled, false);
});

test('iPhone migrates the old large model to the smaller phone model without auto-downloading', async () => {
  const app = harness(saved(), { userAgent: 'iPhone' });
  assert.equal(app.$('model-choice').value, 'phone');
  assert.equal(app.$('model-dtype').value, 'q8');
  assert.equal(app.$('engine').value, 'wasm');
  assert.match(app.$('chat-status').textContent, /exceed iPhone memory/);
  app.enter(); assert.equal(app.workers.length, 0);
  await app.$('enable-ai').onclick();
  assert.equal(app.workers[0].messages[0].model.id, 'onnx-community/SmolLM2-135M-Instruct-ONNX');
  assert.equal(app.workers[0].messages[0].model.dtype, 'q8');
  assert.equal(app.workers[0].messages[0].model.device, 'wasm');
});

test('a browser crash during model loading cannot create an automatic reload/download loop', async () => {
  const storage = new Map();
  const first = harness(storage, { userAgent: 'iPhone' });
  await first.$('enable-ai').onclick();
  assert.equal(JSON.parse(storage.get(key)).phase, 'loading');
  assert.equal(JSON.parse(storage.get(key)).resume, false);
  const interrupted = harness(storage, { userAgent: 'iPhone' }); interrupted.enter();
  assert.equal(interrupted.workers.length, 0);
  assert.match(interrupted.$('chat-status').textContent, /will not retry automatically/);
  first.workers[0].onmessage({ data: { type: 'ready', device: 'CPU' } });
  const completed = harness(storage, { userAgent: 'iPhone' }); completed.enter();
  assert.equal(completed.workers.length, 1);
});
