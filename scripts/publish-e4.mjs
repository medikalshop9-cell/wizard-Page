// Publish only the user-authorized E4 export, outside Git and Vercel builds.
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import path from 'node:path';
import { E4 } from '../experiments/e4/model.js';
const repository = 'medikalshop9-cell/wizard-Page';
const tag = 'afrilearn-e4-982914e103bf';
const source = process.env.AFRILEARN_E4_PATH || path.join(process.env.USERPROFILE, 'Downloads/AFRILEARN_S23_DEPLOYMENT', E4.file);
const partBytes = 1024 ** 3;
if (!process.argv.includes('--publish')) throw Error('Use --publish to publish the original E4 weights for app downloads.');
if ((await stat(source)).size !== E4.bytes) throw Error('Original E4 size mismatch.');
const credential = spawnSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } });
const token = credential.stdout?.split(/\r?\n/).find(line => line.startsWith('password='))?.slice(9);
if (!token) throw Error('GitHub authentication unavailable.');
const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
async function api(endpoint, options = {}) {
  const r = await fetch(`https://api.github.com/repos/${repository}${endpoint}`, { ...options, headers: { ...headers, ...options.headers }, signal: AbortSignal.timeout(60000) });
  if (r.status === 404 && options.optional) return null;
  if (!r.ok) throw Error('GitHub publication request failed: ' + r.status);
  return r.json();
}
const parts = Array.from({ length: Math.ceil(E4.bytes / partBytes) }, (_, i) => ({ index: i, offset: i * partBytes, bytes: Math.min(partBytes, E4.bytes - i * partBytes), name: E4.file + '.part' + String(i + 1).padStart(2, '0') }));
const full = createHash('sha256');
for (const part of parts) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(source, { start: part.offset, end: part.offset + part.bytes - 1 })) { full.update(chunk); hash.update(chunk); }
  part.sha256 = hash.digest('hex');
}
if (full.digest('hex') !== E4.sha256) throw Error('Original E4 SHA-256 mismatch. Nothing was uploaded.');
console.log('Original E4 full SHA-256 verified. Publishing five byte ranges of the same GGUF.');
let release = await api('/releases/tags/' + tag, { optional: true });
if (!release) release = await api('/releases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag_name: tag, target_commitish: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), name: 'AfriLearn E4 original offline model', body: 'Original fine-tuned AfriLearn E4 Q4_K_M GGUF, based on Qwen2.5-7B-Instruct.\n\nThe app downloads these byte ranges automatically, reconstructs the original file in local storage and verifies its full SHA-256 before inference. No model substitution or requantization.\n\nOriginal: ' + E4.file + '\nBytes: ' + E4.bytes + '\nSHA-256: ' + E4.sha256 + '\n\nBase model: https://huggingface.co/Qwen/Qwen2.5-7B-Instruct (Apache-2.0). Physical iPhone memory compatibility is still under validation.', draft: true, prerelease: true }) });
for (const part of parts) {
  let asset = release.assets.find(item => item.name === part.name);
  if (asset && (asset.size !== part.bytes || asset.digest !== 'sha256:' + part.sha256 || asset.state !== 'uploaded')) throw Error('Existing release asset failed integrity checks: ' + part.name);
  if (!asset) {
    const url = new URL(release.upload_url.replace(/\{.*$/, '')); url.searchParams.set('name', part.name);
    console.log('Uploading part ' + (part.index + 1) + '/' + parts.length + ' (' + part.bytes + ' bytes)…');
    const response = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(part.bytes) }, body: createReadStream(source, { start: part.offset, end: part.offset + part.bytes - 1 }), duplex: 'half', signal: AbortSignal.timeout(3600000) });
    if (!response.ok) throw Error('E4 part upload failed: ' + response.status);
    asset = await response.json();
  }
  if (asset.size !== part.bytes || asset.digest !== 'sha256:' + part.sha256 || asset.state !== 'uploaded') throw Error('Uploaded E4 part verification failed.');
  part.assetId = asset.id; part.url = asset.browser_download_url;
  console.log('Verified part ' + (part.index + 1) + ': byte length and GitHub SHA-256 match.');
}
if (release.draft) release = await api('/releases/' + release.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draft: false, make_latest: 'false' }) });
for (const part of parts) part.url = `https://github.com/${repository}/releases/download/${tag}/${part.name}`;
const manifest = { version: 1, ...E4, repository, tag, release: release.html_url, parts };
await mkdir('public/app/e4', { recursive: true });
await writeFile('public/app/e4/download.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Published original E4 and wrote public/app/e4/download.json.');
