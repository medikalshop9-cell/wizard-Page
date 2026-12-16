import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseEmailLink, setupEmailAction } from '../public/app/account-action.js';

const html = await readFile(new URL('../public/app/account-action.html', import.meta.url), 'utf8');
const base = 'https://afrilearn-sigma.vercel.app/app/account-action.html';
const config = { authDomain: 'afrilearn-1e3b1.firebaseapp.com', projectId: 'afrilearn-1e3b1' };
async function harness(query = '', overrides = {}) {
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, { value: '', textContent: '', hidden: true, disabled: false, dataset: {}, focus() { this.focused = true; } }]));
  const $ = id => { assert.ok(nodes.has(id), 'Missing email action control: ' + id); return nodes.get(id); };
  const calls = [], history = [];
  const authApi = {
    checkActionCode: async (...args) => { calls.push(['check', ...args]); return { operation: 'VERIFY_EMAIL' }; },
    applyActionCode: async (...args) => { calls.push(['apply', ...args]); },
    confirmPasswordReset: async (...args) => { calls.push(['reset', ...args]); },
    ...overrides,
  };
  await setupEmailAction({
    window: { AFRILEARN_PILOT: { firebase: config }, location: { href: base + query, pathname: '/app/account-action.html' }, history: { replaceState: (...args) => history.push(args) } },
    document: { getElementById: $ }, loadSdk: async () => ({ authApi, auth: {} }),
  });
  return { $, calls, history };
}
const event = { preventDefault() {} };

test('email verification uses this project and never redirects to a supplied external return URL', async () => {
  const app = await harness('?mode=verifyEmail&oobCode=test-only-code&continueUrl=https://untrusted.invalid/');
  assert.deepEqual(app.calls.map(call => call[0]), ['check', 'apply']);
  assert.equal(app.$('action-heading').textContent, 'Email verified');
  assert.equal(app.$('action-status').dataset.state, 'success');
  assert.equal(app.history[0][2], '/app/account-action.html');
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /href="\/app\/"/);
});

test('expired codes and incorrect action types cannot be applied', async () => {
  const expired = await harness('?mode=verifyEmail&oobCode=test-only-code', { checkActionCode: async () => { throw { code: 'auth/expired-action-code' }; } });
  assert.match(expired.$('action-status').textContent, /expired/);
  assert.equal(expired.calls.length, 0);
  const wrong = await harness('?mode=verifyEmail&oobCode=test-only-code', { checkActionCode: async () => ({ operation: 'PASSWORD_RESET' }) });
  assert.equal(wrong.calls.length, 0);
  assert.equal(wrong.$('action-status').dataset.state, 'error');
});

test('password reset requires a valid matching password and clears it after completion', async () => {
  const app = await harness('?mode=resetPassword&oobCode=test-only-code', { checkActionCode: async () => ({ operation: 'PASSWORD_RESET' }) });
  assert.equal(app.$('reset-form').hidden, false);
  app.$('new-password').value = 'short'; await app.$('reset-form').onsubmit(event);
  assert.equal(app.calls.length, 0);
  app.$('new-password').value = 'test-only-new-password-123!'; app.$('confirm-password').value = 'not-matching';
  await app.$('reset-form').onsubmit(event); assert.equal(app.calls.length, 0);
  app.$('confirm-password').value = app.$('new-password').value; await app.$('reset-form').onsubmit(event);
  assert.equal(app.calls[0][0], 'reset');
  assert.equal(app.$('action-heading').textContent, 'Password updated');
  assert.equal(app.$('new-password').value, ''); assert.equal(app.$('confirm-password').value, '');
});

test('existing Firebase email links can be pasted without opening the blocked host', async () => {
  const app = await harness();
  assert.equal(app.$('link-form').hidden, false); assert.equal(app.calls.length, 0);
  app.$('email-link').value = 'https://afrilearn-1e3b1.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=test-only-code';
  await app.$('link-form').onsubmit(event);
  assert.equal(app.$('action-heading').textContent, 'Email verified');
  assert.equal(app.$('email-link').value, '');
});

test('unrelated domains, unsupported modes and missing codes are rejected before loading auth', () => {
  for (const link of ['https://untrusted.invalid/?mode=verifyEmail&oobCode=test-only-code', base + '?mode=signIn&oobCode=test-only-code', base + '?mode=verifyEmail']) {
    assert.throws(() => parseEmailLink(link, base, config), error => error.code === 'auth/invalid-action-code');
  }
});
