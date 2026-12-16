import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setupLocalAccounts } from '../public/app/local-accounts.js';
const html = await readFile(new URL('../public/app/index.html', import.meta.url), 'utf8');
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function harness() {
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, { value: '', textContent: '', checked: true, hidden: false, children: [], append(child) { this.children.push(child); }, replaceChildren() { this.children = []; }, focus() {} }]));
  const $ = id => { assert.ok(nodes.has(id), 'Missing local account control: ' + id); return nodes.get(id); };
  const listeners = new Map(), calls = [], saved = [];
  let chats = { threads: [] }, learning = { records: [] }, timer;
  const account = { phone: '+15555550100', name: 'Offline test', key: {}, workspace: { chats: { threads: ['saved'] }, learning: { records: ['saved'] } } };
  const vault = {
    list: async () => [],
    create: async data => { calls.push(['create', data]); return account; },
    login: async data => { calls.push(['login', data]); return account; },
    save: async (who, data) => { saved.push(structuredClone(data)); },
  };
  const document = { getElementById: $, createElement: () => ({}) , addEventListener: (name, fn) => listeners.set(name, fn) };
  const window = {
    AfriSetName: name => calls.push(['name', name]), AfriEnterSession: () => calls.push(['enter']), AfriWelcome: () => calls.push(['welcome']),
    AfriResetSession() { chats = null; learning = null; return true; },
    AfriChat: { export: () => chats, restore: data => { chats = data; } },
    AfriLearning: { export: () => learning, restore: data => { learning = data; } },
    addEventListener() {}, AfriAI: { busy: () => false },
  };
  const controller = setupLocalAccounts({ window, document, vault, schedule: fn => { timer = fn; return 1; }, cancel: () => { timer = undefined; } });
  $('account-phone').value = '+15555550100'; $('phone-country').value = '1'; $('password').value = 'Synthetic-password'; $('display-name').value = 'Offline test';
  return { $, window, controller, calls, saved, vault, account, submit: () => $('register').onsubmit({ preventDefault() {} }), change: () => listeners.get('afri-workspace-change')(), saveNow: () => timer?.() };
}
test('the learning entry uses local phone onboarding and has no email or Firebase SDK dependency', () => {
  assert.ok(html.includes('id="account-phone"'));
  assert.ok(!html.includes('id="email"'));
  assert.ok(!html.includes('src="firebase-pilot.js"'));
  assert.ok(!html.includes('src="config.js"'));
});
test('creating a local account enters learning immediately without email or SMS verification', async () => {
  const app = harness(); app.window.AfriChooseAuth('signup'); await app.submit();
  assert.equal(app.calls.find(row => row[0] === 'create')[1].phone, '+15555550100');
  assert.ok(app.calls.some(row => row[0] === 'enter'));
  assert.equal(app.controller.current(), app.account);
  assert.equal(app.$('password').value, '');
});
test('a saved phone account signs in locally and restores chats and learning', async () => {
  const app = harness(); await app.submit();
  assert.ok(app.calls.some(row => row[0] === 'login'));
  await app.controller.flush();
  assert.deepEqual(app.saved.at(-1), app.account.workspace);
});
test('invalid phone numbers and short passwords stay in the form without starting account creation', async () => {
  const app = harness(); app.window.AfriChooseAuth('signup'); app.$('account-phone').value = 'invalid'; await app.submit();
  assert.match(app.$('online-status').textContent, /phone number/);
  app.$('account-phone').value = '+15555550100'; app.$('password').value = 'short'; await app.submit();
  assert.match(app.$('online-status').textContent, /8 characters/);
  assert.ok(!app.calls.some(row => row[0] === 'create'));
});
test('storage errors release the form and report a local save failure', async () => {
  const app = harness(); app.vault.login = async () => { throw Error('Device storage is full.'); }; await app.submit();
  assert.equal(app.$('signin').disabled, false);
  assert.match(app.$('online-status').textContent, /storage is full/);
});
test('signing out saves the workspace before the session is cleared', async () => {
  const app = harness(); await app.submit(); await app.$('logout').onclick();
  assert.deepEqual(app.saved.at(-1), app.account.workspace);
  assert.equal(app.controller.current(), null);
  assert.ok(app.calls.some(row => row[0] === 'welcome'));
});
