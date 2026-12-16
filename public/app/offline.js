import './offline-manifest.js';
import { inspect } from './e4/storage.js';

const manifest = globalThis.AfriOffline;
const appBase = new URL('./', import.meta.url);
export async function inspectOfflineShell(cacheStorage = globalThis.caches, base = appBase) {
  try {
    if (!cacheStorage) return false;
    const cache = await cacheStorage.open(manifest.cache);
    for (const asset of manifest.assets) if (!(await cache.match(new URL(asset, base).href))?.ok) return false;
    return true;
  } catch { return false; }
}
export async function inspectOfflinePackage(cacheStorage = globalThis.caches) {
  const model = await inspect();
  return { downloaded:model.verified,available:model.available,savedBytes:model.bytes,offlineReady:await inspectOfflineShell(cacheStorage) };
}

// The engine and app must be saved as well as the weights. Do not infer this
// from navigator.onLine or a localStorage flag.
export async function prepareOffline({ serviceWorker = globalThis.navigator?.serviceWorker,
  cacheStorage = globalThis.caches, timeout = 60000 } = {}) {
  if (!serviceWorker) throw Error('Offline installation is unavailable in this browser. Open AfriLearn in Safari over HTTPS.');
  let timer, cancelled = false;
  async function controlled() {
    if (!serviceWorker.controller) return false;
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const deadline = setTimeout(() => { channel.port1.close(); resolve(false); }, 500);
      channel.port1.onmessage = event => { clearTimeout(deadline); channel.port1.close(); resolve(event.data?.version === manifest.version); };
      serviceWorker.controller.postMessage({ type: 'offline-version' }, [channel.port2]);
    });
  }
  async function waitForControl() {
    while (!cancelled && !(await controlled())) await new Promise(resolve => setTimeout(resolve, 100));
    return !cancelled;
  }
  const expired = new Promise((_, reject) => { timer = setTimeout(() => { cancelled = true; reject(Error('The offline app could not finish saving. Connect once and tap Finish offline setup. Your model files are kept.')); }, timeout); });
  try {
    return await Promise.race([expired, (async () => {
      if (await inspectOfflineShell(cacheStorage)) { await serviceWorker.ready; return waitForControl(); }
      const registration = await serviceWorker.register(new URL('sw.js', appBase).href, { scope: appBase.href, updateViaCache: 'none' });
      // Register/update resolves before installation finishes. Inspecting the
      // real package also handles a new worker waiting alongside an old one.
      if (await inspectOfflineShell(cacheStorage)) return true;
      await registration.update().catch(() => {});
      while (!cancelled && !(await inspectOfflineShell(cacheStorage))) await new Promise(resolve => setTimeout(resolve, 200));
      if (cancelled) return false;
      await serviceWorker.ready;
      return waitForControl();
    })()]);
  } finally { cancelled = true; clearTimeout(timer); }
}
