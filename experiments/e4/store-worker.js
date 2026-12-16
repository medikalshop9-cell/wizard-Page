import './vendor/sha256.js';
import { E4 } from './model.js';
import { directory, inspect } from './storage.js';
let working = false, previous = -1, last = 0;
function progress(phase, bytes) {
  const percent = Math.floor(bytes / E4.bytes * 100);
  if (percent !== previous || Date.now() - last > 1000) { previous = percent; last = Date.now(); self.postMessage({ type: 'progress', phase, bytes, percent }); }
}
async function writeJson(dir, name, value) {
  const handle = await dir.getFileHandle(name, { create: true });
  if (handle.createSyncAccessHandle) {
    const access = await handle.createSyncAccessHandle();
    try { access.truncate(0); access.write(new TextEncoder().encode(JSON.stringify(value))); access.flush(); } finally { access.close(); }
  } else { const stream = await handle.createWritable(); await stream.write(JSON.stringify(value)); await stream.close(); }
}
self.onmessage = async ({ data }) => {
  if (working || !['download','import'].includes(data.type)) return;
  working = true;
  try {
    const existing = await inspect();
    if (existing.verified) { self.postMessage({ type: 'saved', reused: true, receipt: existing.receipt }); return; }
    const dir = await directory(), handle = await dir.getFileHandle(E4.file, { create: true });
    // Invalidate proof before writing. A partial file can never count as ready.
    await writeJson(dir, 'verified.json', { verified: false });
    const corrupt = existing.receipt?.reason === 'sha-mismatch';
    let offset = data.type === 'download' && !corrupt ? Math.min((await handle.getFile()).size, E4.bytes) : 0;
    if (offset === E4.bytes) offset = 0; // A complete but unverified file needs verification below, not a second download.
    let input, completeAlready = data.type === 'download' && !corrupt && existing.bytes === E4.bytes;
    if (data.type === 'import') {
      if (data.file?.size !== E4.bytes) throw Error('This is not the original 4.68 GB E4 file. No other model is accepted.');
      input = data.file.stream();
    } else if (!completeAlready) {
      const url = new URL('./model.gguf', self.location.href);
      const response = await fetch(url, { headers: offset ? { Range: 'bytes=' + offset + '-' } : {} });
      if (!response.ok || !response.body) throw Error('E4 download is unavailable. Keep the original local test server running for the first download.');
      if (offset && response.status !== 206) offset = 0;
      if (response.status === 206 && response.headers.get('content-range') !== 'bytes ' + offset + '-' + (E4.bytes - 1) + '/' + E4.bytes) throw Error('The source returned an invalid byte range.');
      input = response.body;
    }
    if (!completeAlready) {
      let written = offset;
      const access = handle.createSyncAccessHandle ? await handle.createSyncAccessHandle() : null;
      const stream = access ? null : await handle.createWritable({ keepExistingData: offset > 0 });
      let closed = false;
      try {
        if (!offset) access?.truncate(0); else if (stream) await stream.seek(offset);
        const reader = input.getReader();
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          if (written + value.byteLength > E4.bytes) throw Error('The source is larger than the original E4 export.');
          if (access) { if (access.write(value, { at: written }) !== value.byteLength) throw Error('Incomplete device storage write.'); }
          else await stream.write(value);
          written += value.byteLength; progress('Saving E4', written);
        }
        if (written !== E4.bytes) throw Error('Download interrupted. Completed bytes are kept; use Save E4 to resume.');
        access?.flush(); if (stream) { await stream.close(); closed = true; }
      } finally {
        access?.close();
        // Commit partial bytes on browsers using the asynchronous fallback too.
        if (stream && !closed) await stream.close();
      }
    }
    const file = await handle.getFile(), hash = await self.hashwasm.createSHA256(); hash.init();
    const reader = file.stream().getReader(); let checked = 0; previous = -1;
    while (true) { const { done, value } = await reader.read(); if (done) break; hash.update(value); checked += value.byteLength; progress('Verifying original E4', checked); }
    const sha256 = hash.digest();
    if (sha256 !== E4.sha256) {
      await writeJson(dir, 'verified.json', { verified: false, reason: 'sha-mismatch' });
      throw Error('SHA-256 mismatch. This file is not the verified E4 export. AI will not start.');
    }
    const receipt = { sha256, bytes: file.size, lastModified: file.lastModified, verifiedAt: new Date().toISOString() };
    await writeJson(dir, 'verified.json', receipt);
    self.postMessage({ type: 'saved', receipt, reused: false });
  } catch (error) { self.postMessage({ type: 'error', text: error.message }); }
  finally { working = false; }
};
