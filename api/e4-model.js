// Fixed, bounded model transport. Never accepts an arbitrary destination URL.
// Each response is <=4 MiB, within Vercel's function response size limit.
import { E4, CHUNK_BYTES, PART_BYTES, RELEASE_BASE } from '../public/app/e4/model.js';
const signed = new Map();
const sourceUrl = part => RELEASE_BASE + E4.file + '.part' + String(part + 1).padStart(2, '0');
async function location(part, fetcher, refresh = false) {
  const cached = signed.get(part);
  if (!refresh && cached && cached.expires > Date.now()) return cached.url;
  const r = await fetcher(sourceUrl(part) + (refresh ? '?refresh=' + Date.now() : ''), { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20000) });
  const url = r.headers.get('location');
  if (![301,302,303,307,308].includes(r.status) || !url || new URL(url).protocol !== 'https:' || new URL(url).hostname !== 'release-assets.githubusercontent.com') throw Error('E4 source is not ready.');
  signed.set(part, { url, expires: Date.now() + 20 * 60000 });
  return url;
}
export function chunkRange(value) {
  if (!/^(0|[1-9]\d{0,3})$/.test(value || '')) return null;
  const index = Number(value), start = index * CHUNK_BYTES;
  if (start >= E4.bytes) return null;
  const bytes = Math.min(CHUNK_BYTES, E4.bytes - start), part = Math.floor(start / PART_BYTES), offset = start % PART_BYTES;
  return { index, start, bytes, part, offset };
}
export function createModelHandler(fetcher = globalThis.fetch) {
  return async (request, response) => {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    const url = new URL(request.url, 'https://afrilearn.invalid');
    const range = url.searchParams.getAll('chunk').length === 1 && chunkRange(url.searchParams.get('chunk'));
    if (!range || url.searchParams.get('v') !== E4.sha256) { response.writeHead(400, { 'Cache-Control': 'no-store' }).end('Invalid E4 chunk or version.'); return; }
    try {
      let source;
      for (let attempt = 0; attempt < 2; attempt++) {
        const target = await location(range.part, fetcher, attempt > 0);
        source = await fetcher(target, { headers: { Range: 'bytes=' + range.offset + '-' + (range.offset + range.bytes - 1) }, signal: AbortSignal.timeout(45000) });
        if (![401,403].includes(source.status)) break;
        await source.body?.cancel();
      }
      const partSize = Math.min(PART_BYTES, E4.bytes - range.part * PART_BYTES);
      if (source.status !== 206 || source.headers.get('content-range') !== 'bytes ' + range.offset + '-' + (range.offset + range.bytes - 1) + '/' + partSize) { await source.body?.cancel(); throw Error('Invalid E4 source range.'); }
      const result = new Uint8Array(range.bytes); let written = 0;
      const reader = source.body.getReader();
      try {
        while (true) { const {done,value} = await reader.read(); if (done) break; if (written + value.length > result.length) throw Error('Oversized E4 source.'); result.set(value, written); written += value.length; }
      } finally { await reader.cancel().catch(() => {}); }
      if (written !== range.bytes) throw Error('Incomplete E4 source.');
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(range.bytes),
        'X-AfriLearn-Offset': String(range.start), 'X-AfriLearn-SHA256': E4.sha256,
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'public, max-age=31536000, immutable, no-transform', 'Vercel-CDN-Cache-Control': 'public, max-age=31536000, immutable' });
      response.end(request.method === 'HEAD' ? undefined : result);
    } catch {
      response.writeHead(503, { 'Content-Type':'text/plain', 'Cache-Control':'no-store', 'Retry-After':'5' }).end('E4 download is temporarily unavailable. Saved chunks are kept.');
    }
  };
}
export default createModelHandler();
