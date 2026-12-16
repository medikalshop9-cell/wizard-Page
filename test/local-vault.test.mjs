import assert from 'node:assert/strict';
import test from 'node:test';
import { accountVault, normalizePhone } from '../public/app/local-vault.js';

function storage() {
  const rows = new Map();
  return { rows, get: async key => rows.get(key), put: async row => rows.set(row.phone, row), list: async () => [...rows.values()] };
}
const details = { phone: '+15555550100', name: 'Offline test', password: 'Synthetic-test-password', remember: false };

test('phone onboarding normalizes local numbers without SMS or a network lookup', () => {
  assert.equal(normalizePhone('024 123 4567', '233'), '+233241234567');
  assert.equal(normalizePhone('001 555 555 0100'), '+15555550100');
  assert.equal(normalizePhone('+1 (555) 555-0100'), details.phone);
  assert.throws(() => normalizePhone('not-a-number'), /Enter your phone/);
});
test('offline accounts encrypt saved chats and can sign in again after reload with all network calls rejected', async context => {
  context.mock.method(globalThis, 'fetch', () => { throw Error('Network is disconnected'); });
  const disk = storage(), vault = accountVault({ storage: disk });
  const account = await vault.create(details);
  const workspace = { chats: { threads: [{ messages: [{ role: 'user', content: 'local-only learning question' }] }] }, learning: { records: [{ score: 1, items: [] }] } };
  await vault.save(account, workspace);
  assert.ok(disk.rows.get(details.phone).encrypted instanceof ArrayBuffer);
  assert.ok(!new TextDecoder().decode(disk.rows.get(details.phone).encrypted).includes('local-only learning'));
  const reopened = await accountVault({ storage: disk }).login(details);
  assert.deepEqual(reopened.workspace, workspace);
  await assert.rejects(vault.login({ ...details, password: 'wrong-password' }), /incorrect/);
  await assert.rejects(vault.create(details), /already has a profile/);
  await assert.rejects(vault.login({ phone: '+15555550101', password: details.password }), /No profile/);
});
test('one-tap login is local and can be disabled without deleting saved learning', async () => {
  const disk = storage(), vault = accountVault({ storage: disk });
  await vault.create({ ...details, remember: true });
  assert.equal((await vault.list())[0].trusted, true);
  assert.equal((await vault.login({ phone: details.phone })).phone, details.phone);
  await vault.login({ ...details, remember: false });
  assert.equal((await vault.list())[0].trusted, false);
  await assert.rejects(vault.login({ phone: details.phone }), /Enter the password/);
});
