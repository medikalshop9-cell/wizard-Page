import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { setupAccounts } from '../public/app/firebase-pilot.js';

const html = await readFile(new URL('../public/app/index.html', import.meta.url), 'utf8');
function harness(overrides = {}) {
  const nodes = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, {
    value: '', hidden: false, disabled: false, checked: false, textContent: '', dataset: {},
    focus() { this.focused = true; }, reportValidity() { this.reported = true; },
    checkValidity() { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.value); },
  }]));
  const $ = id => { assert.ok(nodes.has(id), `Missing account control: ${id}`); return nodes.get(id); };
  const calls = [];
  const user = { emailVerified: false, displayName: 'Tester' };
  const authApi = Object.fromEntries(['updateProfile', 'sendEmailVerification', 'signOut', 'reload', 'sendPasswordResetEmail'].map(name => [name, async (...args) => { calls.push({ name, args }); }]));
  for (const name of ['createUserWithEmailAndPassword', 'signInWithEmailAndPassword']) authApi[name] = async (...args) => { calls.push({ name, args }); return { user }; };
  Object.assign(authApi, overrides);
  const window = {
    AFRILEARN_ACCOUNTS: { enabled: true }, AFRILEARN_PILOT: { firebase: {} },
    location: { href: 'https://afrilearn-sigma.vercel.app/app/' },
    AfriSetName(name) { this.name = name; }, AfriResetSession: () => true,
    AfriEnterSession() { this.entered = true; }, AfriWelcome() { this.welcome = true; },
  };
  setupAccounts({ window, document: { getElementById: $ }, loadSdk: async () => ({ authApi, auth: {} }) });
  const fill = () => { $('display-name').value = 'Tester'; $('email').value = 'tester@example.invalid'; $('password').value = 'test-only-password-123!'; $('consent').checked = true; };
  return { $, window, calls, user, fill, submit: () => $('register').onsubmit({ preventDefault() {} }) };
}

test('signup explains password validation before contacting Firebase', async () => {
  const app = harness(); app.window.AfriChooseAuth('signup'); app.fill();
  app.$('password').value = 'short'; await app.submit();
  assert.match(app.$('online-status').textContent, /at least 12/);
  assert.equal(app.$('password-help').hidden, false);
  assert.equal(app.calls.length, 0);
  assert.match(html, /<form id="register" novalidate>/);
});

test('successful signup explains verification and returns to sign-in', async () => {
  const app = harness(); app.window.AfriChooseAuth('signup'); app.fill(); await app.submit();
  assert.equal(app.calls.filter(call => call.name === 'createUserWithEmailAndPassword').length, 1);
  const sent = app.calls.find(call => call.name === 'sendEmailVerification');
  assert.equal(sent.args[1].url, 'https://afrilearn-sigma.vercel.app/app/');
  assert.match(app.$('online-status').textContent, /Account created.*Verification link sent/);
  assert.equal(app.$('online-status').dataset.state, 'success');
  assert.equal(app.$('online-status').focused, true);
  assert.equal(app.$('signin').textContent, 'Sign in');
  assert.equal(app.$('auth-recovery').hidden, false);
  assert.equal(app.$('password').value, '');
  assert.ok(!app.window.entered);
});

test('verification email failure does not hide that the account was created', async () => {
  const app = harness({ sendEmailVerification: async () => { throw { code: 'auth/too-many-requests' }; } });
  app.window.AfriChooseAuth('signup'); app.fill(); await app.submit();
  assert.match(app.$('online-status').textContent, /Account created.*Resend verification/);
  assert.equal(app.$('signin').textContent, 'Sign in');
  assert.equal(app.$('signin').disabled, false);
});

test('unverified accounts stay out of the app; verified accounts can enter', async () => {
  const app = harness(); app.fill(); await app.submit();
  assert.ok(!app.window.entered);
  assert.match(app.$('online-status').textContent, /Verify your email/);
  assert.equal(app.calls.filter(call => call.name === 'sendEmailVerification').length, 0);
  app.user.emailVerified = true; app.fill(); await app.submit();
  assert.equal(app.window.entered, true);
  assert.equal(app.window.name, 'Tester');
  assert.equal(app.$('register').hidden, true);
});

test('wrong credentials show a useful message and release the form for retry', async () => {
  const app = harness({ signInWithEmailAndPassword: async () => { throw { code: 'auth/invalid-credential' }; } });
  app.fill(); await app.submit();
  assert.match(app.$('online-status').textContent, /Email or password is incorrect/);
  assert.equal(app.$('signin').disabled, false);
  assert.equal(app.$('password').value, '');
  assert.ok(!app.window.entered);
});

test('verification can be resent and password recovery does not disclose account existence', async () => {
  const app = harness(); app.fill(); await app.$('resend-verification').onclick();
  assert.match(app.$('online-status').textContent, /Verification link sent/);
  assert.equal(app.calls.filter(call => call.name === 'sendEmailVerification').length, 1);
  const unknown = harness({ sendPasswordResetEmail: async () => { throw { code: 'auth/user-not-found' }; } });
  unknown.$('email').value = 'missing@example.invalid'; await unknown.$('reset-password').onclick();
  assert.match(unknown.$('online-status').textContent, /If this email has an account/);
});
