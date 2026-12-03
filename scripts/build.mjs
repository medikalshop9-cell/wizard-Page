import { cp, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const resources = new Set([...html.matchAll(/(?:src|href)="(\/[^\"]+)"/g)].map(match => decodeURIComponent(match[1])));
for (const resource of resources) {
  const filename = resource.startsWith('/assets/') || resource.startsWith('/downloads/')
    ? path.join(root, 'public', resource.slice(1))
    : path.join(root, resource.slice(1));
  try {
    const info = await stat(filename);
    if (!info.isFile() || info.size === 0) throw new Error('Empty or invalid file');
  } catch {
    throw new Error(`Missing or empty site resource: ${resource}. Include this file in the Git commit before deploying.`);
  }
}
await mkdir(output, { recursive: true });
for (const file of ['index.html', 'styles.css', 'app.js', 'comments.js']) {
  await cp(path.join(root, file), path.join(output, file));
}
await cp(path.join(root, 'public'), output, { recursive: true });
console.log('AfriLearn built successfully in dist/.');
