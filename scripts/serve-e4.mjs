// Private loopback-only validation server. Original GGUF is opened read-only,
// stays outside public/ and Git, and is never uploaded to an external host.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import { E4 } from '../experiments/e4/model.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'experiments/e4');
const model = process.env.AFRILEARN_E4_PATH || path.join(process.env.USERPROFILE || '', 'Downloads/AFRILEARN_S23_DEPLOYMENT', E4.file);
const modelInfo = await stat(model);
if (modelInfo.size !== E4.bytes) throw Error('The E4 source size does not match the manifest.');
const journal = { model: E4, modelRequests: [], appRequests: 0 };
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 58246;
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.wasm':'application/wasm', '.webmanifest':'application/manifest+json' };
const record = () => writeFile(path.join(root, 'secrets/e4-server-stats.json'), JSON.stringify(journal, null, 2));
const server = http.createServer(async (request, response) => {
  try {
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405).end(); return; }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const isModel = pathname === '/model.gguf';
    const filename = isModel ? model : path.resolve(directory, pathname === '/' ? 'index.html' : pathname.slice(1));
    if (!isModel && !filename.startsWith(directory + path.sep)) { response.writeHead(403).end(); return; }
    const info = await stat(filename); if (!info.isFile()) { response.writeHead(404).end(); return; }
    let start = 0, end = info.size - 1, status = 200;
    if (request.headers.range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
      if (!match || Number(match[1]) >= info.size) { response.writeHead(416, { 'Content-Range': 'bytes */' + info.size }).end(); return; }
      start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2]));
      if (end < start) { response.writeHead(416).end(); return; } status = 206;
    }
    const headers = { 'Content-Type': isModel ? 'application/octet-stream' : types[path.extname(filename)] || 'text/plain',
      'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': isModel ? 'no-store' : 'no-cache',
      'Cross-Origin-Opener-Policy':'same-origin', 'Cross-Origin-Embedder-Policy':'require-corp', 'Cross-Origin-Resource-Policy':'same-origin',
      'X-Content-Type-Options':'nosniff' };
    if (isModel) headers.ETag = '"' + E4.sha256 + '"';
    if (status === 206) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + info.size;
    response.writeHead(status, headers);
    if (request.method === 'HEAD') { response.end(); return; }
    const stream = createReadStream(filename, { start, end });
    if (isModel) {
      const entry = { at: new Date().toISOString(), start, end, bytes: 0, completed: false }; journal.modelRequests.push(entry);
      stream.on('data', bytes => { entry.bytes += bytes.length; });
      response.on('finish', () => { entry.completed = true; void record(); console.log(JSON.stringify({ modelTransferCompleted: entry.bytes, modelRequests: journal.modelRequests.length })); });
      response.on('close', () => { void record(); });
    } else journal.appRequests++;
    stream.on('error', () => response.destroy()); response.on('close', () => stream.destroy()); stream.pipe(response);
  } catch { response.writeHead(404).end('Not found'); }
});
server.listen(port, '127.0.0.1', () => console.log('E4 private test: http://localhost:' + port + '/'));
