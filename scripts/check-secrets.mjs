import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const textTypes = /\.(?:html|css|js|mjs|json|txt|md|yaml|yml|toml|py|ipynb)$/i;
const privateName = /(?:^|\/)(?:\.env(?:\.[^/]*)?|[^/]+\.env(?:\.[^/]*)?|[^/]*firebase-adminsdk[^/]*\.json|[^/]*service[_-]?account[^/]*\.json|[^/]*\.(?:pem|key))$/i;
const privateContent = /-----BEGIN [A-Z ]*PRIVATE KEY-----|"type"\s*:\s*"service_account"/;

async function checkFile(filename, relative) {
  if (relative !== '.env.example' && privateName.test(relative)) {
    throw new Error(`Private configuration must not be published or committed: ${relative}`);
  }
  if (textTypes.test(filename) || relative === '.env.example') {
    const source = await readFile(filename, 'utf8');
    if (privateContent.test(source)) throw new Error(`Private credential material detected in ${relative}`);
    for (const [encoded] of source.matchAll(/[A-Za-z0-9+/_-]{200,}={0,2}/g)) {
      if (privateContent.test(Buffer.from(encoded, 'base64').toString('utf8'))) throw new Error(`Encoded private credential material detected in ${relative}`);
    }
  }
}

export async function assertPublicSafe(directory = path.join(root, 'public')) {
  async function visit(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const filename = path.join(current, entry.name);
      const relative = path.relative(root, filename).replaceAll('\\', '/');
      if (entry.isSymbolicLink()) throw new Error(`Public assets must not link to private files: ${relative}`);
      if (entry.isDirectory()) await visit(filename);
      else await checkFile(filename, relative);
    }
  }
  await visit(directory);
}

export async function assertGitSafe() {
  const result = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error('Could not inspect Git files for private credentials.');
  for (const relative of result.stdout.split('\0').filter(Boolean)) {
    try { await checkFile(path.join(root, relative), relative.replaceAll('\\', '/')); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await assertPublicSafe();
  await assertGitSafe();
  console.log('Private credentials are excluded from public assets and Git candidates.');
}
