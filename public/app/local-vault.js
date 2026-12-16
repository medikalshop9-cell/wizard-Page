// Device-only accounts. No fetch, Firebase, SMS, email or remote verification.
const encoder = new TextEncoder(), decoder = new TextDecoder();
export function normalizePhone(value, callingCode = '233') {
  let phone = String(value || '').trim().replace(/[\s().-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (!phone.startsWith('+')) phone = '+' + callingCode + phone.replace(/^0+/, '');
  if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw Error('Enter your phone number, including a country code.');
  return phone;
}
export function indexedAccounts(indexedDB = globalThis.indexedDB) {
  let database;
  async function open() {
    if (!indexedDB) throw Error('Device storage is unavailable. Use a normal browser tab.');
    return database ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('afrilearn-offline-accounts-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('accounts', { keyPath: 'phone' });
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(Error('Could not open saved profiles.'));
    });
  }
  async function run(mode, action) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('accounts', mode), request = action(transaction.objectStore('accounts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(Error('Could not save this profile. Check available device storage.'));
    });
  }
  return { get: phone => run('readonly', store => store.get(phone)), put: row => run('readwrite', store => store.put(row)), list: () => run('readonly', store => store.getAll()) };
}
export function accountVault({ storage = indexedAccounts(), crypto = globalThis.crypto } = {}) {
  const random = size => crypto.getRandomValues(new Uint8Array(size));
  async function keyFor(password, salt) {
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function seal(data, key) {
    const iv = random(12);
    return { iv, encrypted: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(data))) };
  }
  async function unseal(row, key) {
    try { return JSON.parse(decoder.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv }, key, row.encrypted))); }
    catch { throw Error('The password is incorrect for this saved profile.'); }
  }
  return {
    list: async () => (await storage.list()).map(row => ({ phone: row.phone, name: row.name, trusted: Boolean(row.trustedKey) })),
    async create({ phone, name = '', password, remember = true }) {
      phone = normalizePhone(phone);
      if (typeof password !== 'string' || password.length < 8 || password.length > 128) throw Error('Use a password with at least 8 characters.');
      if (await storage.get(phone)) throw Error('This phone number already has a profile on this device. Choose Sign in.');
      const salt = random(16), key = await keyFor(password, salt), workspace = { chats: null, learning: null };
      const row = { phone, name: String(name).trim().slice(0, 60), salt, ...(await seal(workspace, key)), ...(remember ? { trustedKey: key } : {}) };
      await storage.put(row); return { phone, name: row.name, key, workspace };
    },
    async login({ phone, password, remember = true }) {
      phone = normalizePhone(phone);
      const row = await storage.get(phone);
      if (!row) throw Error('No profile with this number is saved on this device. Choose Create account.');
      const key = password ? await keyFor(password, row.salt) : row.trustedKey;
      if (!key) throw Error('Enter the password for this saved profile.');
      const workspace = await unseal(row, key);
      if (remember) row.trustedKey = key; else delete row.trustedKey;
      await storage.put(row); return { phone, name: row.name, key, workspace };
    },
    async save(account, workspace) {
      const row = await storage.get(account.phone);
      if (!row) throw Error('This profile is no longer saved on this device.');
      await storage.put({ ...row, ...(await seal(workspace, account.key)) });
    },
  };
}
