import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, writeFile, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readFirebaseCredentials, validateServiceAccount } from '../api/_credentials.mjs';
import healthHandler from '../api/health.js';
import { serializeVercelEnvironment } from '../scripts/setup-vercel.mjs';
import { assertPublicSafe } from '../scripts/check-secrets.mjs';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credential = {
  type: 'service_account', project_id: 'example-project',
  client_email: 'firebase-test@example-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
};
const publishingKey = 'test-only-long-publishing-key-without-spaces';
const parseEnv = source => Object.fromEntries(source.trim().split('\n').map(line => {
  const index = line.indexOf('='); return [line.slice(0, index), line.slice(index + 1)];
}));

test('Vercel export has two single-line values and round-trips without a JSON upload', () => {
  const output = serializeVercelEnvironment(credential, publishingKey);
  const env = parseEnv(output);
  assert.equal(output.trim().split('\n').length, 2);
  assert.equal(Object.keys(env).length, 2);
  assert.equal(env.BLOG_ADMIN_KEY, publishingKey);
  assert.ok(!output.includes(credential.private_key));
  const result = readFirebaseCredentials(env);
  assert.equal(result.private_key, credential.private_key);
  assert.equal(result.project_id, credential.project_id);
});

test('generated credentials take priority over an older broken JSON setting', () => {
  const env = parseEnv(serializeVercelEnvironment(credential, publishingKey));
  env.FIREBASE_SERVICE_ACCOUNT_JSON = 'an older failed setting';
  assert.equal(readFirebaseCredentials(env).client_email, credential.client_email);
  env.FIREBASE_SERVICE_ACCOUNT_BASE64 = '"' + env.FIREBASE_SERVICE_ACCOUNT_BASE64.match(/.{1,80}/g).join('\n') + '"';
  assert.equal(readFirebaseCredentials(env).private_key, credential.private_key);
});

test('existing JSON, split fields and local file configurations still work', async () => {
  assert.equal(readFirebaseCredentials({ FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(credential) }).project_id, credential.project_id);
  const split = readFirebaseCredentials({ FIREBASE_PROJECT_ID: credential.project_id, FIREBASE_CLIENT_EMAIL: credential.client_email, FIREBASE_PRIVATE_KEY: credential.private_key.replaceAll('\n', '\\n') });
  assert.equal(split.private_key, credential.private_key);
  const folder = await mkdtemp(path.join(os.tmpdir(), 'afrilearn-key-test-'));
  const filename = path.join(folder, 'credential.json');
  try {
    await writeFile(filename, JSON.stringify(credential));
    assert.equal(readFirebaseCredentials({ FIREBASE_SERVICE_ACCOUNT_PATH: filename }).private_key, credential.private_key);
  } finally { await unlink(filename); await rmdir(folder); }
});

test('invalid configuration errors do not echo credential values', () => {
  assert.throws(() => readFirebaseCredentials({ FIREBASE_SERVICE_ACCOUNT_BASE64: 'not-valid!!' }), /BASE64 is invalid/);
  assert.throws(() => readFirebaseCredentials({ FIREBASE_SERVICE_ACCOUNT_JSON: 'private-broken-value' }), error => !error.message.includes('private-broken-value'));
  assert.throws(() => validateServiceAccount({ projectId: 'browser-config-only' }), /service-account file/);
  assert.throws(() => validateServiceAccount({ ...credential, private_key: 'private-invalid-value' }), error => !error.message.includes('private-invalid-value'));
});

test('encoded credentials are rejected if accidentally put in public assets', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'afrilearn-public-test-'));
  const filename = path.join(folder, 'accidental.txt');
  try {
    await writeFile(filename, serializeVercelEnvironment(credential, publishingKey));
    await assert.rejects(() => assertPublicSafe(folder), /Encoded private credential material/);
  } finally { await unlink(filename); await rmdir(folder); }
});

test('health endpoint gives useful setup errors without exposing secret values', async () => {
  const names = ['VERCEL', 'FIREBASE_SERVICE_ACCOUNT_BASE64', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_SERVICE_ACCOUNT_PATH', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'BLOG_ADMIN_KEY'];
  const original = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const call = async () => {
    const response = { setHeader() {}, end(value) { this.body = JSON.parse(value); } };
    await healthHandler({ method: 'GET' }, response);
    return response;
  };
  try {
    names.forEach(name => delete process.env[name]);
    process.env.VERCEL = '1';
    let response = await call();
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.code, 'MISSING_FIREBASE_CREDENTIALS');
    process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = parseEnv(serializeVercelEnvironment(credential, publishingKey)).FIREBASE_SERVICE_ACCOUNT_BASE64;
    response = await call();
    assert.equal(response.statusCode, 503);
    assert.equal(response.body.code, 'MISSING_ADMIN_KEY');
    assert.ok(!JSON.stringify(response.body).includes(credential.client_email));
    assert.ok(!JSON.stringify(response.body).includes(credential.private_key));
  } finally {
    names.forEach(name => { if (original[name] === undefined) delete process.env[name]; else process.env[name] = original[name]; });
  }
});
