import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  const source = await readFile(path.join(root, '.env'), 'utf8');
  for (const line of source.split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
} catch (error) { if (error.code !== 'ENOENT') throw error; }

const { seedExistingCommunity } = await import('../api/_store.mjs');
try {
  const result = await seedExistingCommunity();
  console.log(JSON.stringify(result));
  process.exit(0);
} catch (error) {
  console.error('Could not migrate existing Voices content:', error.code || error.name);
  process.exit(1);
}
