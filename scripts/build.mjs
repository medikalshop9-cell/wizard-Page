import { cp, mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPublicSafe } from './check-secrets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const htmlFiles = ['index.html', 'blog.html', 'discussion.html'];
const vercelConfig = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8'));
const redirectSources = new Set((vercelConfig.redirects || []).map(rule => rule.source));
const resources = new Set();
for (const page of htmlFiles) {
  const html = await readFile(path.join(root, page), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="(\/[^"#]*)/g)) {
    const resource = decodeURIComponent(match[1]);
    if (resource && resource !== '/') resources.add(resource);
  }
}
for (const resource of resources) {
  if (redirectSources.has(resource)) continue;
  const filename = resource === '/app/'
    ? path.join(root, 'public', 'app', 'index.html')
    : resource.startsWith('/assets/') || resource.startsWith('/downloads/') || resource.startsWith('/app/')
    ? path.join(root, 'public', resource.slice(1))
    : path.join(root, resource.slice(1));
  try {
    const info = await stat(filename);
    if (!info.isFile() || info.size === 0) throw new Error('Empty or invalid file');
  } catch {
    throw new Error(`Missing or empty site resource: ${resource}. Include this file in the Git commit before deploying.`);
  }
}
await assertPublicSafe();
await assertPublicSafe(path.join(root, 'experiments', 'e4'));
async function rejectResearchWeights(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) await rejectResearchWeights(filename);
    else if (entry.name.toLowerCase().endsWith('.gguf')) throw Error('Research GGUF files must stay outside the website build.');
  }
}
await rejectResearchWeights(path.join(root, 'experiments', 'e4'));
await rejectResearchWeights(path.join(root, 'public'));
if (path.dirname(output) !== root || path.basename(output) !== 'dist') throw new Error('Invalid build output directory.');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'blog.html', 'discussion.html', 'styles.css', 'app.js', 'comments.js']) {
  await cp(path.join(root, file), path.join(output, file));
}
await cp(path.join(root, 'public'), output, { recursive: true });
// Separate E4 validation page. The GGUF stays outside the repository/build.
await cp(path.join(root, 'experiments', 'e4'), path.join(output, 'e4-test'), { recursive: true });
console.log('AfriLearn built successfully in dist/.');
