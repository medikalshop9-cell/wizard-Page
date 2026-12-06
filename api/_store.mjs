import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { educatorMigration, educatorPost, educatorVoices } from './_seed.mjs';
import { readFirebaseCredentials } from './_credentials.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localStorePath = path.join(process.env.AFRILEARN_DATA_DIR || path.join(projectRoot, 'data'), 'community.json');
const rateBuckets = new Map();
const communityEvents = new EventEmitter();
communityEvents.setMaxListeners(0);
let localWriteQueue = Promise.resolve();
let cachedDb = null;

export class HttpError extends Error {
  constructor(status, message, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function loadServiceAccount() {
  try { return readFirebaseCredentials(); }
  catch (error) { throw new HttpError(503, error.message, 'INVALID_FIREBASE_CONFIG'); }
}

export function getStorageConfig() {
  const isVercel = Boolean(process.env.VERCEL);
  const adminKey = process.env.BLOG_ADMIN_KEY?.trim() || '';
  const serviceAccount = loadServiceAccount();

  if (serviceAccount) {
    return { mode: 'firebase', serviceAccount, isVercel, adminKey, adminKeyRequired: true };
  }
  if (isVercel) {
    return { mode: 'unconfigured', serviceAccount: null, isVercel, adminKey, adminKeyRequired: true };
  }
  return { mode: 'local', serviceAccount: null, isVercel, adminKey, adminKeyRequired: Boolean(adminKey) };
}

function getFirestoreDb(config) {
  if (cachedDb) return cachedDb;
  const app = getApps().length > 0
    ? getApp()
    : initializeApp({ credential: cert(config.serviceAccount) });
  cachedDb = getFirestore(app);
  return cachedDb;
}

function collection(db, name) {
  return db.collection(`${process.env.FIREBASE_COLLECTION_PREFIX || ''}${name}`);
}

function revisionRef(db) {
  return collection(db, 'community_meta').doc('live');
}

export async function checkBackendHealth() {
  const config = getStorageConfig();
  if (config.mode === 'unconfigured') throw new HttpError(503, 'Import the private Vercel environment file, or add FIREBASE_SERVICE_ACCOUNT_BASE64, then redeploy.', 'MISSING_FIREBASE_CREDENTIALS');
  assertConfigured(config);
  if (config.adminKeyRequired && !config.adminKey) throw new HttpError(503, 'Add BLOG_ADMIN_KEY in Vercel Environment Variables and redeploy.', 'MISSING_ADMIN_KEY');
  if (config.mode === 'firebase') {
    try { await revisionRef(getFirestoreDb(config)).get(); }
    catch (error) { throw mapFirestoreError(error); }
  }
  return { ok: true, storage: config.mode, publishingConfigured: Boolean(config.adminKey) };
}

function makeRevision(kind = 'community') {
  return { version: crypto.randomUUID(), kind, updatedAt: new Date().toISOString() };
}

export async function watchCommunityChanges(onChange, onError) {
  const config = getStorageConfig();
  assertConfigured(config);
  if (config.mode === 'firebase') {
    return revisionRef(getFirestoreDb(config)).onSnapshot(snapshot => {
      onChange(snapshot.exists ? snapshot.data() : { version: 'initial', kind: 'community' });
    }, error => onError(mapFirestoreError(error)));
  }
  communityEvents.on('change', onChange);
  try {
    const data = await readLocalData();
    onChange(data.revision || { version: 'initial', kind: 'community' });
  } catch (error) {
    communityEvents.off('change', onChange);
    throw error;
  }
  return () => communityEvents.off('change', onChange);
}

function mapFirestoreError(error) {
  if (error instanceof HttpError) return error;
  const message = String(error?.message || '');
  if (error?.code === 5 || /database.*does not exist|NOT_FOUND/i.test(message)) {
    return new HttpError(
      503,
      'Cloud Firestore database is not created yet for this Firebase project. Create a Firestore database in Firebase Console first.',
      'FIRESTORE_NOT_INITIALIZED'
    );
  }
  if (error?.code === 7 || /PERMISSION_DENIED|disabled/i.test(message)) {
    return new HttpError(
      503,
      'Cloud Firestore API permission is denied or not enabled for this Firebase project.',
      'FIRESTORE_PERMISSION_DENIED'
    );
  }
  return new HttpError(502, 'Community updates are temporarily unavailable. Please try again shortly.', 'FIRESTORE_ERROR');
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

export function sendApiError(res, error) {
  if (error instanceof HttpError) {
    sendJson(res, error.status, { error: error.message, code: error.code });
    return;
  }
  console.error('[AfriLearn API Error]', error);
  sendJson(res, 500, { error: 'Unexpected server error.', code: 'INTERNAL_ERROR' });
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (Array.isArray(req.body)) throw new HttpError(400, 'JSON payload must be an object.');
    if (Buffer.byteLength(JSON.stringify(req.body)) > 256 * 1024) throw new HttpError(413, 'Request body is too large.');
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body) > 256 * 1024) throw new HttpError(413, 'Request body is too large.');
    try {
      const parsed = JSON.parse(req.body);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'JSON payload must be an object.');
      return parsed;
    } catch {
      throw new HttpError(400, 'Invalid JSON payload.');
    }
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > 256 * 1024) {
      throw new HttpError(413, 'Request body is too large.');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new HttpError(400, 'JSON payload must be an object.');
    }
    return parsed;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Invalid JSON payload.');
  }
}

export function enforceRateLimit(req, keyPrefix, maxRequests = 20, windowMs = 10 * 60 * 1000) {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') || req.socket?.remoteAddress || 'unknown';
  const bucketKey = `${keyPrefix}:${clientIp}`;
  const now = Date.now();
  const timestamps = (rateBuckets.get(bucketKey) || []).filter(ts => now - ts < windowMs);
  if (timestamps.length >= maxRequests) {
    throw new HttpError(429, 'Too many submissions. Please wait a few minutes and try again.', 'RATE_LIMITED');
  }
  timestamps.push(now);
  rateBuckets.set(bucketKey, timestamps);
  if (rateBuckets.size > 500) {
    for (const [k, list] of rateBuckets) {
      if (list.every(ts => now - ts >= windowMs)) rateBuckets.delete(k);
    }
  }
}

export function requireBlogAdmin(req, body) {
  const config = getStorageConfig();
  if (config.adminKeyRequired && !config.adminKey) {
    throw new HttpError(
      503,
      'Blog publishing is not configured yet. Please contact the site administrator.',
      'MISSING_ADMIN_KEY'
    );
  }
  if (!config.adminKey) return;

  const headerKey = typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'].trim() : '';
  const bodyKey = typeof body?.adminKey === 'string' ? body.adminKey.trim() : '';
  const candidate = headerKey || bodyKey;
  if (!candidate) {
    throw new HttpError(401, 'Admin key is required to manage blog posts.', 'UNAUTHORIZED');
  }
  const expectedDigest = crypto.createHash('sha256').update(config.adminKey).digest();
  const actualDigest = crypto.createHash('sha256').update(candidate).digest();
  if (!crypto.timingSafeEqual(expectedDigest, actualDigest)) {
    throw new HttpError(401, 'Invalid admin key.', 'UNAUTHORIZED');
  }
}

export function cleanText(value, { label, min = 0, max = 500, required = false }) {
  const str = typeof value === 'string' ? value.trim() : '';
  if (required && !str) {
    throw new HttpError(400, `${label} is required.`);
  }
  if (str && str.length < min) {
    throw new HttpError(400, `${label} must be at least ${min} characters.`);
  }
  if (str.length > max) {
    throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  }
  return str;
}

export function rejectHoneypot(body) {
  if (typeof body?.website === 'string' && body.website.trim().length > 0) {
    throw new HttpError(400, 'Submission rejected.');
  }
}

function makeSlug(title, unique = false) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'post';
  return unique ? `${base}-${crypto.randomBytes(3).toString('hex')}` : base;
}

async function readLocalData() {
  try {
    const raw = await readFile(localStorePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      revision: parsed.revision || null,
      migrations: Array.isArray(parsed.migrations) ? parsed.migrations : [],
    };
  } catch (error) {
    if (error.code === 'ENOENT') return { posts: [], comments: [], migrations: [] };
    throw error;
  }
}

async function writeLocalData(mutator, kind = 'community') {
  const task = localWriteQueue.then(async () => {
    const data = await readLocalData();
    const result = await mutator(data);
    data.revision = makeRevision(kind);
    await mkdir(path.dirname(localStorePath), { recursive: true });
    const tempFile = `${localStorePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tempFile, JSON.stringify(data, null, 2), 'utf8');
    await rename(tempFile, localStorePath);
    communityEvents.emit('change', data.revision);
    return result;
  });
  localWriteQueue = task.catch(() => {});
  return task;
}

function assertConfigured(config) {
  if (config.mode === 'unconfigured') {
    throw new HttpError(
      503,
      'Community updates are temporarily unavailable. Please try again shortly.',
      'BACKEND_UNCONFIGURED'
    );
  }
}

export async function seedExistingCommunity() {
  const config = getStorageConfig();
  assertConfigured(config);
  const timestamp = Date.now();
  const { id: postId, ...post } = educatorPost;
  const postData = { ...post, createdAt: new Date(timestamp).toISOString() };
  const comments = educatorVoices.map((voice, index) => ({
    ...voice, postId, topic: 'Educator voices',
    createdAt: new Date(timestamp - index).toISOString(),
  }));

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const marker = collection(db, 'community_meta').doc(educatorMigration);
      const postRef = collection(db, 'blog_posts').doc(postId);
      const commentRefs = comments.map(comment => collection(db, 'discussion_comments').doc(comment.id));
      return await db.runTransaction(async transaction => {
        const markerSnapshot = await transaction.get(marker);
        if (markerSnapshot.exists) return { alreadyMigrated: true, createdPosts: 0, createdComments: 0 };
        const snapshots = await Promise.all([postRef, ...commentRefs].map(ref => transaction.get(ref)));
        let createdPosts = 0;
        let createdComments = 0;
        if (!snapshots[0].exists) { transaction.create(postRef, postData); createdPosts++; }
        comments.forEach(({ id, ...comment }, index) => {
          if (!snapshots[index + 1].exists) { transaction.create(commentRefs[index], comment); createdComments++; }
        });
        transaction.create(marker, { completedAt: postData.createdAt });
        transaction.set(revisionRef(db), makeRevision('community'), { merge: true });
        return { alreadyMigrated: false, createdPosts, createdComments };
      });
    } catch (error) { throw mapFirestoreError(error); }
  }

  return writeLocalData(data => {
    if (data.migrations.includes(educatorMigration)) return { alreadyMigrated: true, createdPosts: 0, createdComments: 0 };
    let createdPosts = 0;
    let createdComments = 0;
    if (!data.posts.some(row => row.id === postId)) { data.posts.push({ id: postId, ...postData }); createdPosts++; }
    comments.forEach(comment => {
      if (!data.comments.some(row => row.id === comment.id)) { data.comments.push(comment); createdComments++; }
    });
    data.migrations.push(educatorMigration);
    return { alreadyMigrated: false, createdPosts, createdComments };
  });
}

function normalizePost(id, row, commentCount = 0) {
  return {
    id,
    slug: row.slug,
    title: row.title,
    author: row.author,
    summary: row.summary || '',
    content: row.content,
    createdAt: row.createdAt,
    commentCount,
  };
}

function normalizeComment(id, row, postLookup = new Map()) {
  const postId = row.postId || null;
  const linked = postId ? postLookup.get(postId) : null;
  return {
    id,
    postId,
    postSlug: linked?.slug || row.postSlug || null,
    postTitle: linked?.title || row.postTitle || null,
    name: row.name,
    role: row.role || '',
    topic: row.topic || '',
    comment: row.comment,
    createdAt: row.createdAt,
  };
}

export async function listBlogPosts({ slug } = {}) {
  const config = getStorageConfig();
  if (config.mode === 'unconfigured') {
    return {
      configured: false,
      storage: 'unconfigured',
      adminKeyRequired: config.adminKeyRequired,
      posts: [],
    };
  }

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const snapshot = slug
        ? await collection(db, 'blog_posts').where('slug', '==', slug).limit(1).get()
        : await collection(db, 'blog_posts').orderBy('createdAt', 'desc').limit(100).get();

      const docs = snapshot.docs.map(doc => ({ id: doc.id, data: doc.data() }));
      const counts = new Map();
      const postIds = docs.map(item => item.id);
      for (let i = 0; i < postIds.length; i += 30) {
        const chunk = postIds.slice(i, i + 30);
        const commentSnap = await collection(db, 'discussion_comments')
          .where('postId', 'in', chunk)
          .select('postId')
          .get();
        for (const cDoc of commentSnap.docs) {
          const pid = cDoc.data().postId;
          if (pid) counts.set(pid, (counts.get(pid) || 0) + 1);
        }
      }

      return {
        configured: true,
        storage: 'firebase',
        adminKeyRequired: config.adminKeyRequired,
        posts: docs.map(doc => normalizePost(doc.id, doc.data, counts.get(doc.id) || 0)),
      };
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  const data = await readLocalData();
  const counts = new Map();
  for (const comment of data.comments) {
    if (comment.postId) counts.set(comment.postId, (counts.get(comment.postId) || 0) + 1);
  }
  const filtered = slug ? data.posts.filter(p => p.slug === slug) : data.posts;
  const sorted = [...filtered].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return {
    configured: true,
    storage: 'local',
    adminKeyRequired: config.adminKeyRequired,
    posts: sorted.map(row => normalizePost(row.id, row, counts.get(row.id) || 0)),
  };
}

export async function createBlogPost(input) {
  const config = getStorageConfig();
  assertConfigured(config);

  const title = cleanText(input.title, { label: 'Title', min: 3, max: 160, required: true });
  const author = cleanText(input.author, { label: 'Author', min: 1, max: 80, required: true });
  const summary = cleanText(input.summary, { label: 'Summary', max: 300 });
  const content = cleanText(input.content, { label: 'Article content', min: 10, max: 20000, required: true });

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const baseSlug = makeSlug(title, false);
      const existing = await collection(db, 'blog_posts').where('slug', '==', baseSlug).limit(1).get();
      const slug = existing.empty ? baseSlug : makeSlug(title, true);
      const docData = {
        slug,
        title,
        author,
        summary,
        content,
        createdAt: new Date().toISOString(),
      };
      const ref = collection(db, 'blog_posts').doc();
      const batch = db.batch();
      batch.create(ref, docData);
      batch.set(revisionRef(db), makeRevision('blogs'), { merge: true });
      await batch.commit();
      return normalizePost(ref.id, docData, 0);
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  return writeLocalData(data => {
    const baseSlug = makeSlug(title, false);
    const slugTaken = data.posts.some(p => p.slug === baseSlug);
    const post = {
      id: crypto.randomUUID(),
      slug: slugTaken ? makeSlug(title, true) : baseSlug,
      title,
      author,
      summary,
      content,
      createdAt: new Date().toISOString(),
    };
    data.posts.unshift(post);
    return normalizePost(post.id, post, 0);
  });
}

export async function deleteBlogPost(id) {
  const config = getStorageConfig();
  assertConfigured(config);
  const cleanId = cleanText(id, { label: 'Post ID', min: 1, max: 120, required: true });
  if (!/^[A-Za-z0-9_-]+$/.test(cleanId)) throw new HttpError(400, 'Invalid post ID.');

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const postRef = collection(db, 'blog_posts').doc(cleanId);
      const snap = await postRef.get();
      if (!snap.exists) throw new HttpError(404, 'Blog post not found.', 'NOT_FOUND');

      const commentsSnap = await collection(db, 'discussion_comments').where('postId', '==', cleanId).get();
      const refs = [postRef, ...commentsSnap.docs.map(doc => doc.ref)];
      for (let i = 0; i < refs.length; i += 450) {
        const batch = db.batch();
        refs.slice(i, i + 450).forEach(ref => batch.delete(ref));
        if (i + 450 >= refs.length) batch.set(revisionRef(db), makeRevision('blogs'), { merge: true });
        await batch.commit();
      }
      return true;
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  return writeLocalData(data => {
    const index = data.posts.findIndex(p => p.id === cleanId);
    if (index === -1) throw new HttpError(404, 'Blog post not found.', 'NOT_FOUND');
    data.posts.splice(index, 1);
    data.comments = data.comments.filter(c => c.postId !== cleanId);
    return true;
  });
}

export async function listDiscussionComments({ postId } = {}) {
  const config = getStorageConfig();
  if (config.mode === 'unconfigured') {
    return {
      configured: false,
      storage: 'unconfigured',
      comments: [],
    };
  }

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const snapshot = postId
        ? await collection(db, 'discussion_comments').where('postId', '==', postId).limit(200).get()
        : await collection(db, 'discussion_comments').orderBy('createdAt', 'desc').limit(200).get();

      const docs = snapshot.docs
        .map(doc => ({ id: doc.id, data: doc.data() }))
        .sort((a, b) => new Date(b.data.createdAt) - new Date(a.data.createdAt));

      const referencedPostIds = [...new Set(docs.map(item => item.data.postId).filter(Boolean))];
      const postLookup = new Map();
      if (referencedPostIds.length > 0) {
        const postRefs = referencedPostIds.map(pid => collection(db, 'blog_posts').doc(pid));
        const postSnaps = await db.getAll(...postRefs);
        for (const pSnap of postSnaps) {
          if (pSnap.exists) {
            const pData = pSnap.data();
            postLookup.set(pSnap.id, { slug: pData.slug, title: pData.title });
          }
        }
      }

      return {
        configured: true,
        storage: 'firebase',
        comments: docs.map(doc => normalizeComment(doc.id, doc.data, postLookup)),
      };
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  const data = await readLocalData();
  const postLookup = new Map(data.posts.map(p => [p.id, { slug: p.slug, title: p.title }]));
  const filtered = postId ? data.comments.filter(c => c.postId === postId) : data.comments;
  const sorted = [...filtered].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return {
    configured: true,
    storage: 'local',
    comments: sorted.map(row => normalizeComment(row.id, row, postLookup)),
  };
}

export async function createDiscussionComment(input) {
  const config = getStorageConfig();
  assertConfigured(config);
  rejectHoneypot(input);

  const name = cleanText(input.name, { label: 'Name', min: 1, max: 80, required: true });
  const role = cleanText(input.role, { label: 'Role or school', max: 100 });
  const topic = cleanText(input.topic, { label: 'Topic', max: 120 });
  const comment = cleanText(input.comment, { label: 'Comment', min: 1, max: 2000, required: true });
  const postId = cleanText(input.postId, { label: 'Post ID', max: 120 }) || null;
  if (postId && !/^[A-Za-z0-9_-]+$/.test(postId)) throw new HttpError(400, 'Invalid post ID.');

  if (config.mode === 'firebase') {
    try {
      const db = getFirestoreDb(config);
      const postLookup = new Map();
      if (postId) {
        const postSnap = await collection(db, 'blog_posts').doc(postId).get();
        if (!postSnap.exists) throw new HttpError(404, 'Referenced blog post was not found.', 'POST_NOT_FOUND');
        const pData = postSnap.data();
        postLookup.set(postSnap.id, { slug: pData.slug, title: pData.title });
      }
      const docData = {
        postId,
        name,
        role,
        topic,
        comment,
        createdAt: new Date().toISOString(),
      };
      const ref = collection(db, 'discussion_comments').doc();
      const batch = db.batch();
      batch.create(ref, docData);
      batch.set(revisionRef(db), makeRevision('comments'), { merge: true });
      await batch.commit();
      return normalizeComment(ref.id, docData, postLookup);
    } catch (error) {
      throw mapFirestoreError(error);
    }
  }

  return writeLocalData(data => {
    let linkedPost = null;
    if (postId) {
      linkedPost = data.posts.find(p => p.id === postId);
      if (!linkedPost) throw new HttpError(404, 'Referenced blog post was not found.', 'POST_NOT_FOUND');
    }
    const entry = {
      id: crypto.randomUUID(),
      postId,
      name,
      role,
      topic,
      comment,
      createdAt: new Date().toISOString(),
    };
    data.comments.unshift(entry);
    const postLookup = linkedPost ? new Map([[linkedPost.id, { slug: linkedPost.slug, title: linkedPost.title }]]) : new Map();
    return normalizeComment(entry.id, entry, postLookup);
  });
}
