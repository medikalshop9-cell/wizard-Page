import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFirebaseCredentials, validateServiceAccount } from '../api/_credentials.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function serializeVercelEnvironment(credential, publishingKey) {
  const account = validateServiceAccount(credential);
  if (typeof publishingKey !== 'string' || publishingKey.trim().length < 24 || /\s/.test(publishingKey)) throw new Error('Use a publishing key of at least 24 characters without whitespace.');
  const payload = {
    type: 'service_account',
    project_id: account.project_id,
    client_email: account.client_email,
    private_key: account.private_key,
  };
  return `FIREBASE_SERVICE_ACCOUNT_BASE64=${Buffer.from(JSON.stringify(payload)).toString('base64')}\nBLOG_ADMIN_KEY=${publishingKey}\n`;
}

async function main() {
  const filename = path.join(projectRoot, '.env');
  const localSource = await readFile(filename, 'utf8').catch(error => { if (error.code === 'ENOENT') return ''; throw error; });
  const environment = {};
  for (const line of localSource.split(/\r?\n/)) {
    const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (match) environment[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  Object.assign(environment, process.env);
  const keyArgument = process.argv.indexOf('--key');
  const account = keyArgument >= 0
    ? validateServiceAccount(JSON.parse(await readFile(process.argv[keyArgument + 1], 'utf8')))
    : readFirebaseCredentials(environment);
  if (!account) throw new Error('Set FIREBASE_SERVICE_ACCOUNT_PATH in your private .env, or pass --key followed by the downloaded service-account file path.');

  const publishingKey = environment.BLOG_ADMIN_KEY?.trim() || randomBytes(32).toString('base64url');
  const exportContents = serializeVercelEnvironment(account, publishingKey);
  const relative = 'secrets/vercel.env';
  const ignored = spawnSync('git', ['check-ignore', '--', relative], { cwd: projectRoot, encoding: 'utf8' });
  if (ignored.status !== 0) throw new Error('The private export is not excluded from Git. Add secrets/ to .gitignore before continuing.');
  await mkdir(path.join(projectRoot, 'secrets'), { recursive: true });
  await writeFile(path.join(projectRoot, relative), exportContents, { mode: 0o600 });
  if (!environment.BLOG_ADMIN_KEY) await writeFile(filename, `${localSource.trimEnd()}\nBLOG_ADMIN_KEY=${publishingKey}\n`, { mode: 0o600 });
  console.log('Created secrets/vercel.env with 2 private server variables. No secret values were printed.');
  console.log('Vercel project > Settings > Environment Variables > Import .env > select this file.');
  console.log('Use the Secret type, select Production (and Preview if needed), save, then redeploy.');
  console.log('Verify the new deployment at /api/health. Keep the export private; base64 is encoding, not encryption.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
