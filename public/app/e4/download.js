import './vendor/sha256.js';
import { E4, CHUNK_BYTES } from './model.js';
import { directory, inspect } from './storage.js';
export async function writeReceipt(dir, value) {
  const handle = await dir.getFileHandle('verified.json', { create: true });
  const data = new TextEncoder().encode(JSON.stringify(value));
  if (handle.createSyncAccessHandle) {
    const access = await handle.createSyncAccessHandle();
    try { access.truncate(0); access.write(data); access.flush(); } finally { access.close(); }
  } else { const stream = await handle.createWritable(); await stream.write(data); await stream.close(); }
}
export async function downloadE4({ fetcher = globalThis.fetch, report = () => {}, model = E4, chunkBytes = CHUNK_BYTES, inspectFile = inspect, getDirectory = directory, estimate = () => navigator.storage?.estimate?.(), createHash = () => globalThis.hashwasm.createSHA256() } = {}) {
  const existing = await inspectFile();
  if (!existing.available) throw Error('This browser cannot save E4. Use a normal Safari tab or installed app with website storage enabled.');
  if (existing.verified) { report({ phase: 'saved', percent: 100, savedBytes: model.bytes, downloadedBytes: model.bytes }); return { reused: true }; }
  const dir = await getDirectory(), handle = await dir.getFileHandle(model.file, { create: true });
  const file = await handle.getFile();
  const corrupt = existing.receipt?.reason === 'sha-mismatch';
  let position = corrupt ? 0 : Math.min(file.size, model.bytes);
  const complete = position === model.bytes;
  if (!complete) position = Math.floor(position / chunkBytes) * chunkBytes;
  const quota = await Promise.resolve(estimate?.()).catch(() => null);
  if (quota?.quota && quota.quota - (quota.usage || 0) < model.bytes - position + 32 * 1024 ** 2) throw Error('Not enough website storage for E4. Free at least ' + ((model.bytes - position) / 1e9 + 0.1).toFixed(1) + ' GB and try again.');
  await writeReceipt(dir, { verified: false });
  if (!complete) {
    const access = handle.createSyncAccessHandle ? await handle.createSyncAccessHandle() : null;
    let stream;
    const pending = new Map(), controllers = new Map();
    function request(index) {
      if (!pending.has(index)) {
        const controller = new AbortController(); controllers.set(index,controller);
        const url = new URL('../../api/e4-model?chunk=' + index + '&v=' + model.sha256, new URL('../', import.meta.url));
        pending.set(index, Promise.resolve().then(()=>fetcher(url,{signal:controller.signal})).then(response=>({response}),error=>({error})));
      }
      return pending.get(index);
    }
    try {
      if (access) access.truncate(position);
      else { stream = await handle.createWritable({ keepExistingData: true }); await stream.truncate(position); await stream.seek(position); }
      while (position < model.bytes) {
        const chunk = Math.floor(position / chunkBytes), expected = Math.min(chunkBytes, model.bytes - position), begin = position;
        report({ phase:'downloading', percent:Math.min(99,Math.floor(position/model.bytes*100)), savedBytes:position, downloadedBytes:position });
        // Four bounded requests overlap network latency while storage writes
        // remain ordered. At most 16 MiB is in flight, never the entire GGUF.
        for (let ahead=0;ahead<4 && (chunk+ahead)*chunkBytes<model.bytes;ahead++) request(chunk+ahead);
        const {response,error} = await request(chunk);
        pending.delete(chunk);
        if(error)throw error;
        const declared = response.headers.get('content-length');
        if (!response.ok || !response.body || (declared && Number(declared) !== expected) || response.headers.get('x-afrilearn-offset') !== String(position)) { await response.body?.cancel(); throw Error('E4 download interrupted. Tap Finish download to continue; completed chunks are kept.'); }
        const reader = response.body.getReader();
        try {
          while (true) {
            const {done,value} = await reader.read(); if (done) break;
            if (position + value.byteLength > begin + expected) throw Error('E4 download returned an invalid size.');
            if (access) { if (access.write(value, {at:position}) !== value.byteLength) throw Error('Incomplete storage write.'); }
            else await stream.write(value);
            position += value.byteLength;
          }
        } finally { await reader.cancel().catch(() => {}); }
        if (position !== begin + expected) throw Error('E4 download interrupted. Completed chunks are kept.');
        access?.flush(); controllers.delete(chunk);
      }
    } finally {
      for(const controller of controllers.values())controller.abort();
      for(const value of pending.values())void value.then(({response})=>response?.body?.cancel()).catch(()=>{});
      access?.close(); if (stream) await stream.close();
    }
  }
  const saved = await handle.getFile(), hash = await createHash(); hash.init();
  const reader = saved.stream().getReader(); let checked = 0, lastPercent = -1;
  while (true) {
    const {done,value} = await reader.read(); if (done) break;
    hash.update(value); checked += value.byteLength;
    const percent = Math.floor(checked/model.bytes*100);
    if (percent !== lastPercent) { lastPercent = percent; report({phase:'verifying',percent:Math.min(99,percent),savedBytes:saved.size,downloadedBytes:saved.size}); }
  }
  if (saved.size !== model.bytes || hash.digest() !== model.sha256) {
    await writeReceipt(dir,{verified:false,reason:'sha-mismatch'});
    throw Error('E4 integrity check failed. Tap Download again to replace the damaged file. No other model will be used.');
  }
  const receipt = { sha256:model.sha256,bytes:saved.size,lastModified:saved.lastModified,verifiedAt:new Date().toISOString() };
  await writeReceipt(dir,receipt);
  report({phase:'saved',percent:100,savedBytes:model.bytes,downloadedBytes:model.bytes});
  return {reused:false};
}
