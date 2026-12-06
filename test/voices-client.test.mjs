import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { educatorVoices } from '../api/_seed.mjs';

test('Voices renders the shared comment feed and refreshes on a live notification', async () => {
  const nodes = new Map();
  const timers = new Map();
  const streams = [];
  let timerId = 0;
  let comments = educatorVoices.map(voice => ({ ...voice, createdAt: new Date().toISOString() }));

  class Element {
    constructor() {
      this.children = []; this.attributes = new Map(); this.events = new Map(); this.style = {};
      const values = new Set();
      this.classList = { add: value => values.add(value), remove: value => values.delete(value), toggle: (value, force) => { if (force) values.add(value); else values.delete(value); } };
    }
    addEventListener(type, callback) { this.events.set(type, callback); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    append(...elements) { this.children.push(...elements); }
    replaceChildren(fragment) { this.children = [...fragment.children]; }
    querySelectorAll() { return []; }
    contains(element) { return element === this; }
    focus() {}
    scrollIntoView() {}
  }
  class EventSource {
    constructor(url) { assert.equal(url, '/api/live'); this.readyState = 1; this.events = new Map(); streams.push(this); }
    addEventListener(type, callback) { this.events.set(type, callback); }
    close() { this.readyState = 2; }
  }
  class IntersectionObserver { observe() {} unobserve() {} }
  const document = new Element();
  document.body = new Element();
  document.documentElement = new Element();
  document.documentElement.scrollHeight = 5000;
  document.hidden = false;
  document.querySelector = selector => {
    if (selector === '#discussion-form' || selector === '#blog-container') return null;
    if (!nodes.has(selector)) nodes.set(selector, new Element());
    return nodes.get(selector);
  };
  document.querySelectorAll = () => [];
  document.createElement = document.createDocumentFragment = () => new Element();
  document.getElementById = () => null;
  const window = new Element();
  Object.assign(window, { innerHeight: 900, scrollY: 0, location: { hash: '', search: '' }, EventSource });
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.requestAnimationFrame = callback => callback();
  window.setTimeout = callback => { const id = ++timerId; timers.set(id, callback); return id; };
  window.clearTimeout = id => timers.delete(id);
  window.setInterval = () => 1;

  vm.runInNewContext(await readFile(new URL('../app.js', import.meta.url), 'utf8'), {
    window, document, EventSource, IntersectionObserver, navigator: { onLine: true },
    fetch: async url => {
      assert.equal(url, '/api/discussions');
      return { ok: true, json: async () => ({ configured: true, comments }) };
    },
  });
  const settle = async () => { for (let tick = 0; tick < 15; tick++) await Promise.resolve(); };
  await settle();
  const grid = nodes.get('#comments-grid');
  assert.equal(grid.children.length, 4);
  assert.equal(grid.children[0].children[0].children[0].textContent, 'Joyce');
  assert.equal(streams.length, 1);

  comments = [{ id: 'new-reader', name: 'A new reader', role: 'Teacher', comment: 'A new comment in the shared feed.' }, ...comments];
  streams[0].events.get('community')({ data: JSON.stringify({ version: 'new-version' }) });
  for (const [id, callback] of [...timers]) { timers.delete(id); callback(); }
  await settle();
  assert.equal(grid.children.length, 5);
  assert.equal(grid.children[0].children[0].children[0].textContent, 'A new reader');
  assert.equal(grid.children[0].children[2].children[0].textContent, 'A new comment in the shared feed.');
});
