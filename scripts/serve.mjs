import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const valueOf = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const buildDirectory = valueOf('--dir');
const root = buildDirectory ? path.resolve(projectRoot, buildDirectory) : projectRoot;
const assetRoot = buildDirectory ? path.join(root, 'assets') : path.join(root, 'public', 'assets');
const downloadRoot = buildDirectory ? path.join(root, 'downloads') : path.join(root, 'public', 'downloads');
const port = Number(valueOf('--port') ?? process.env.PORT ?? 5173);
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const entryFiles = new Set(['/index.html', '/styles.css', '/app.js', '/comments.js']);

const server = http.createServer(async (request, response) => {
  try {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    let filename;
    if (pathname === '/') filename = path.join(root, 'index.html');
    else if (entryFiles.has(pathname)) filename = path.join(root, pathname.slice(1));
    else if (pathname === '/downloads/AfriLearn_Complete_Setup.exe') filename = path.join(downloadRoot, 'AfriLearn_Complete_Setup.exe');
    else if (pathname.startsWith('/assets/')) {
      filename = path.resolve(assetRoot, pathname.slice('/assets/'.length));
      if (!filename.startsWith(`${assetRoot}${path.sep}`)) {
        response.writeHead(403).end();
        return;
      }
    } else {
      response.writeHead(404).end('Not found');
      return;
    }

    const info = await stat(filename);
    if (!info.isFile()) {
      response.writeHead(404).end('Not found');
      return;
    }
    const headers = {
      'Content-Type': mimeTypes[path.extname(filename).toLowerCase()] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (pathname === '/downloads/AfriLearn_Complete_Setup.exe') {
      headers['Content-Disposition'] = 'attachment; filename="AfriLearn_Complete_Setup.exe"';
    }
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    if (request.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (!match || (!match[1] && !match[2])) {
        response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
        return;
      }
      if (!match[1]) start = Math.max(0, info.size - Number(match[2]));
      else {
        start = Number(match[1]);
        if (match[2]) end = Math.min(Number(match[2]), info.size - 1);
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= info.size) {
        response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
        return;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;
    }
    headers['Content-Length'] = end - start + 1;
    response.writeHead(status, headers);
    if (request.method === 'HEAD') response.end();
    else {
      const stream = createReadStream(filename, { start, end });
      stream.on('error', () => response.destroy());
      response.on('close', () => stream.destroy());
      stream.pipe(response);
    }
  } catch (error) {
    if (!response.headersSent) response.writeHead(error.code === 'ENOENT' ? 404 : 400);
    response.end('Not found');
  }
});

server.on('error', error => {
  console.error(`Could not start AfriLearn: ${error.message}`);
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log(`AfriLearn is ready at http://localhost:${port}`);
  console.log('Press Ctrl+C to stop.');
});
