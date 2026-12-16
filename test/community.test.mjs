import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readFirebaseCredentials } from '../api/_credentials.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const useFirebase = process.env.AFRILEARN_TEST_FIREBASE === '1';
const prefix = `qa_${randomUUID().replaceAll('-', '')}_`;
const publishingKey = 'test-only-publishing-key-for-isolated-community-checks';

async function startServer(dataDirectory) {
  const env = { ...process.env, BLOG_ADMIN_KEY: publishingKey, AFRILEARN_DATA_DIR: dataDirectory, FIREBASE_COLLECTION_PREFIX: prefix };
  if (useFirebase && process.env.AFRILEARN_TEST_BASE64 === '1') {
    const exported = await readFile(path.join(root, 'secrets', 'vercel.env'), 'utf8');
    env.FIREBASE_SERVICE_ACCOUNT_BASE64 = exported.match(/^FIREBASE_SERVICE_ACCOUNT_BASE64=(.*)$/m)?.[1];
    assert.ok(env.FIREBASE_SERVICE_ACCOUNT_BASE64);
    env.FIREBASE_SERVICE_ACCOUNT_JSON = 'old failed JSON setting';
    env.FIREBASE_SERVICE_ACCOUNT_PATH = '';
    env.VERCEL = '1';
  }
  if (!useFirebase) {
    for (const name of ['FIREBASE_SERVICE_ACCOUNT_PATH', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_SERVICE_ACCOUNT_BASE64', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) env[name] = '';
  }
  const child = spawn(process.execPath, ['scripts/serve.mjs', '--port', '0'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Test server did not start.')), 15000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.stdout.on('data', chunk => {
      const match = String(chunk).match(/http:\/\/localhost:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Test server exited with ${code}.`)); });
  });
  return { child, base, env };
}

async function openStream(base) {
  const controller = new AbortController();
  const response = await fetch(`${base}/api/live`, { signal: controller.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const events = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
          if (frame.startsWith('event: unavailable')) throw new Error('Live stream unavailable.');
          if (frame.startsWith('event: community')) events.push(JSON.parse(frame.match(/data: (.*)/)[1]));
        }
      }
    } catch (error) { if (error.name !== 'AbortError') events.push({ error }); }
  })();
  return {
    async next() {
      const deadline = Date.now() + 12000;
      while (!events.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
      assert.ok(events.length, 'Expected a live community event.');
      const event = events.shift(); if (event.error) throw event.error; return event;
    },
    async close() { controller.abort(); await pump; },
  };
}

async function cleanupFirebase() {
  if (!useFirebase) return;
  const { cert, initializeApp, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const envText = await readFile(path.join(root, '.env'), 'utf8').catch(() => '');
  const environment = {};
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match) environment[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
  }
  Object.assign(environment, process.env);
  if (process.env.AFRILEARN_TEST_BASE64 === '1') {
    const exported = await readFile(path.join(root, 'secrets', 'vercel.env'), 'utf8');
    environment.FIREBASE_SERVICE_ACCOUNT_BASE64 = exported.match(/^FIREBASE_SERVICE_ACCOUNT_BASE64=(.*)$/m)?.[1];
  }
  const credential = readFirebaseCredentials(environment);
  const app = initializeApp({ credential: cert(credential) }, `cleanup-${prefix}`);
  const db = getFirestore(app);
  try {
    assert.match(prefix, /^qa_[a-f0-9]+_$/);
    for (const suffix of ['blog_posts', 'discussion_comments', 'community_meta']) {
      const snapshot = await db.collection(prefix + suffix).get();
      if (!snapshot.empty) {
        const batch = db.batch(); snapshot.docs.forEach(doc => batch.delete(doc.ref)); await batch.commit();
      }
    }
  } finally { await db.terminate(); await deleteApp(app); }
}

test('publishing, comments, persistence, live notifications, and private configuration', { timeout: 60000 }, async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'afrilearn-community-'));
  let server;
  const streams = [];
  try {
    server = await startServer(temporary);
    const request = async (resource, { method = 'GET', body, admin = false } = {}) => {
      const response = await fetch(server.base + resource, {
        method,
        headers: { 'Content-Type': 'application/json', ...(admin ? { 'x-admin-key': publishingKey } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, data: await response.json() };
    };
    const initial = await request('/api/blogs');
    assert.equal(initial.status, 200);
    assert.equal(initial.data.storage, useFirebase ? 'firebase' : 'local');
    assert.equal(initial.data.adminKeyRequired, true);
    assert.deepEqual(initial.data.posts, []);
    const health = await request('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.storage, useFirebase ? 'firebase' : 'local');
    assert.equal(health.data.publishingConfigured, true);
    assert.ok(!JSON.stringify(health.data).includes('private_key'));
    const streamA = await openStream(server.base); streams.push(streamA);
    const streamB = await openStream(server.base); streams.push(streamB);
    await streamA.next(); await streamB.next();

    const article = { title: 'Isolated integration test', author: 'AfriLearn test', summary: 'Temporary test content.', content: 'This post belongs only to an isolated test collection.' };
    assert.equal((await request('/api/blogs', { method: 'POST', body: article })).status, 401);
    const published = await request('/api/blogs', { method: 'POST', body: article, admin: true });
    assert.equal(published.status, 201);
    const eventA = await streamA.next(); const eventB = await streamB.next();
    assert.equal(eventA.version, eventB.version);
    const id = published.data.post.id;

    assert.equal((await request('/api/discussions', { method: 'POST', body: { name: 'Test', comment: 'Blocked bot', website: 'bot.invalid' } })).status, 400);
    assert.equal((await request('/api/discussions', { method: 'POST', body: [] })).status, 400);
    assert.equal((await request('/api/discussions', { method: 'POST', body: { name: 'Test', comment: 'Invalid path', postId: '../private' } })).status, 400);
    const posted = await request('/api/discussions', { method: 'POST', body: { postId: id, name: 'Temporary reader', role: 'Test', comment: '<script>literal text only</script>' } });
    assert.equal(posted.status, 201);
    assert.equal(posted.data.comment.postTitle, article.title);
    assert.notEqual((await streamA.next()).version, eventA.version);
    await streamB.next();
    const listing = await request('/api/blogs');
    assert.equal(listing.data.posts[0].commentCount, 1);
    const comments = await request(`/api/discussions?postId=${id}`);
    assert.equal(comments.data.comments[0].id, posted.data.comment.id);
    assert.equal(comments.data.comments[0].comment, '<script>literal text only</script>');
    assert.equal((await fetch(server.base + '/.env')).status, 404);
    assert.equal((await fetch(server.base + '/api/_store.mjs')).status, 404);
    assert.ok(!JSON.stringify(listing.data).includes(publishingKey));
    assert.ok(!JSON.stringify(listing.data).includes('private_key'));

    await Promise.all(streams.splice(0).map(stream => stream.close()));
    server.child.kill(); await new Promise(resolve => server.child.once('exit', resolve));
    server = await startServer(temporary);
    const persisted = await request('/api/blogs');
    assert.equal(persisted.data.posts[0].id, id);
    assert.equal((await request(`/api/blogs?id=${id}`, { method: 'DELETE', admin: true })).status, 200);
    assert.deepEqual((await request('/api/discussions')).data.comments, []);
    assert.deepEqual((await request('/api/blogs')).data.posts, []);

    const migrate = () => {
      const result = spawnSync(process.execPath, ['scripts/seed-community.mjs'], { cwd: root, env: server.env, encoding: 'utf8', timeout: 20000 });
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout.trim());
    };
    assert.deepEqual(migrate(), { alreadyMigrated: false, createdPosts: 1, createdComments: 4 });
    const seededPosts = (await request('/api/blogs')).data.posts;
    const seededComments = (await request('/api/discussions')).data.comments;
    assert.equal(seededPosts.length, 1);
    assert.equal(seededPosts[0].commentCount, 4);
    assert.equal(seededComments.length, 4);
    assert.deepEqual(seededComments.map(comment => comment.name), ['Joyce', 'Mrs Adeolu', 'Gloria', 'Lola']);
    assert.deepEqual(migrate(), { alreadyMigrated: true, createdPosts: 0, createdComments: 0 });
    assert.equal((await request('/api/discussions')).data.comments.length, 4);
    const general = await request('/api/discussions', { method: 'POST', body: { name: 'New reader', comment: 'A new voice in the same shared feed.' } });
    assert.equal(general.status, 201);
    assert.equal(general.data.url, `/blog.html#comment-${general.data.comment.id}`);
    assert.equal((await request('/api/discussions')).data.comments.length, 5);
    for (const route of ['/discussion', '/discussion.html']) {
      const redirect = await fetch(server.base + route, { redirect: 'manual' });
      assert.equal(redirect.status, 308);
      assert.equal(redirect.headers.get('location'), '/blog.html');
    }
    for (const [filename, asset] of [
      ['AfriLearn-Lite-0.5.0-x64-setup.exe', 'AfriLearn-Lite-0.5.0-x64-setup.exe'],
      ['AfriLearn-Research-0.3.0-x64-setup.exe', 'AfriLearn-Lite-0.5.0-x64-setup.exe'],
      ['AfriLearn-Android.apk', 'AfriLearn-Android.apk'],
      ['AfriLearn_Complete_Setup.exe', 'AfriLearn-Lite-0.5.0-x64-setup.exe'],
    ]) {
      const download = await fetch(`${server.base}/downloads/${filename}`, { redirect: 'manual' });
      assert.equal(download.status, 307);
      assert.equal(download.headers.get('location'), `https://github.com/medikalshop9-cell/wizard-Page/releases/download/afrilearn-downloads-2026-12-16/${asset}`);
    }
    const appRedirect = await fetch(server.base + '/app', { redirect: 'manual' });
    assert.equal(appRedirect.status, 308);
    assert.equal(appRedirect.headers.get('location'), '/app/');
    const appPage = await fetch(server.base + '/app/');
    assert.equal(appPage.status, 200);
    assert.equal(await appPage.text(), await readFile(path.join(root, 'public/app/index.html'), 'utf8'));
    const appDirectory = path.join(root, 'public/app');
    const appEntries = await readdir(appDirectory, { recursive: true, withFileTypes: true });
    for (const entry of appEntries.filter(entry => entry.isFile())) {
      const filename = path.relative(appDirectory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
      const resource = await fetch(`${server.base}/app/${filename}`);
      assert.equal(resource.status, 200, `Web app file must be served: ${filename}`);
      assert.deepEqual(Buffer.from(await resource.arrayBuffer()), await readFile(path.join(root, 'public/app', filename)));
      if (/\.m?js$/.test(filename)) assert.match(resource.headers.get('content-type'), /javascript/);
      if (filename.endsWith('.wasm')) assert.equal(resource.headers.get('content-type'), 'application/wasm');
      if (filename.endsWith('.webmanifest')) assert.match(resource.headers.get('content-type'), /application\/manifest\+json/);
    }
    const manifest = await (await fetch(server.base + '/app/manifest.webmanifest')).json();
    const emailPage = await fetch(server.base + '/app/account-action.html?mode=verifyEmail&oobCode=test-only-code');
    assert.equal(emailPage.headers.get('cache-control'), 'no-store');
    assert.equal(emailPage.headers.get('referrer-policy'), 'no-referrer');
    assert.match(emailPage.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(new URL(manifest.scope, server.base + '/app/').pathname, '/app/');
    assert.equal(new URL(manifest.start_url, server.base + '/app/').pathname, '/app/');
    for (const route of ['/', '/blog.html']) {
      const html = await (await fetch(server.base + route)).text();
      assert.equal((html.match(/>Blog &amp; Discussion<\/a>/g) || []).length, 2);
      assert.ok(!html.includes('href="/discussion.html"'));
    }
  } finally {
    await Promise.all(streams.map(stream => stream.close()));
    server?.child.kill();
    await cleanupFirebase();
    for (const entry of await readdir(temporary)) await unlink(path.join(temporary, entry));
    await rmdir(temporary);
  }
});
