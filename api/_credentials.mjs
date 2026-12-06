import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const unwrap = value => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.replace(/^(['"])([\s\S]*)\1$/, '$2');
};

export function validateServiceAccount(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Use a Firebase Admin service-account credential.');
  const projectId = unwrap(value.project_id || value.projectId);
  const clientEmail = unwrap(value.client_email || value.clientEmail);
  const privateKey = unwrap(value.private_key || value.privateKey).replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error('Firebase Admin credentials need project_id, client_email and private_key. Use the service-account file, not the browser configuration.');
  }
  if (!/^[^@\s]+@[^@\s]+$/.test(clientEmail)) throw new Error('The Firebase service-account email is invalid.');
  try { createPrivateKey(privateKey); }
  catch { throw new Error('The Firebase private key is incomplete or incorrectly formatted. Regenerate the private Vercel environment file.'); }
  return { ...value, project_id: projectId, client_email: clientEmail, private_key: privateKey.endsWith('\n') ? privateKey : `${privateKey}\n` };
}

function parseCredentialJson(source, variable) {
  let value;
  try { value = JSON.parse(source); }
  catch { throw new Error(`${variable} is not valid credential JSON. Run npm run setup:vercel and import the generated .env file.`); }
  return validateServiceAccount(value);
}

export function readFirebaseCredentials(environment = process.env) {
  // The generated single-line value takes precedence over an older failed JSON setting.
  const encoded = unwrap(environment.FIREBASE_SERVICE_ACCOUNT_BASE64).replace(/\s/g, '');
  if (encoded) {
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded) || encoded.length % 4 === 1) throw new Error('FIREBASE_SERVICE_ACCOUNT_BASE64 is invalid. Import the generated private .env file again.');
    return parseCredentialJson(Buffer.from(encoded, 'base64').toString('utf8'), 'FIREBASE_SERVICE_ACCOUNT_BASE64');
  }
  const raw = unwrap(environment.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (raw) return parseCredentialJson(raw, 'FIREBASE_SERVICE_ACCOUNT_JSON');

  const projectId = unwrap(environment.FIREBASE_PROJECT_ID);
  const clientEmail = unwrap(environment.FIREBASE_CLIENT_EMAIL);
  const privateKey = unwrap(environment.FIREBASE_PRIVATE_KEY);
  if (projectId || clientEmail || privateKey) return validateServiceAccount({ project_id: projectId, client_email: clientEmail, private_key: privateKey });

  const filename = unwrap(environment.FIREBASE_SERVICE_ACCOUNT_PATH);
  if (!filename) return null;
  let contents;
  try { contents = readFileSync(path.isAbsolute(filename) ? filename : path.resolve(root, filename), 'utf8'); }
  catch { throw new Error('Could not read FIREBASE_SERVICE_ACCOUNT_PATH. Windows file paths are local-only; import the generated private environment file into Vercel.'); }
  return parseCredentialJson(contents, 'FIREBASE_SERVICE_ACCOUNT_PATH');
}
