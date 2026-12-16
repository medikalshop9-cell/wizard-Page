import http from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import blogsHandler from '../api/blogs.js';
import discussionsHandler from '../api/discussions.js';
import liveHandler from '../api/live.js';
import healthHandler from '../api/health.js';
import e4ModelHandler from '../api/e4-model.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  const envText = await readFile(path.join(projectRoot, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const rawValue = trimmed.slice(eq + 1).trim();
    const value = rawValue.replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[key] === undefined) process.env[key] = value;
  }
} catch {}

const args = process.argv.slice(2);
const valueOf = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const buildDirectory = valueOf('--dir');
const root = buildDirectory ? path.resolve(projectRoot, buildDirectory) : projectRoot;
const assetRoot = buildDirectory ? path.join(root, 'assets') : path.join(root, 'public', 'assets');
const appRoot = buildDirectory ? path.join(root, 'app') : path.join(root, 'public', 'app');
const e4Root = buildDirectory ? path.join(root, 'e4-test') : path.join(root, 'experiments', 'e4');
const vercelConfig = JSON.parse(await readFile(path.join(projectRoot, 'vercel.json'), 'utf8'));
const redirects = new Map((vercelConfig.redirects || []).map(rule => [rule.source, rule]));
const port = Number(valueOf('--port') ?? process.env.PORT ?? 5173);
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const entryFiles = new Set(['/index.html', '/blog.html', '/discussion.html', '/styles.css', '/app.js', '/comments.js']);
const pageRoutes = new Map([['/blog', 'blog.html']]);
const apiRoutes = new Map([['/api/blogs', blogsHandler], ['/api/discussions', discussionsHandler], ['/api/live', liveHandler], ['/api/health', healthHandler], ['/api/e4-model', e4ModelHandler]]);

const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const apiHandler = apiRoutes.get(pathname);
    if (apiHandler) {
      await apiHandler(request, response);
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    if (redirects.has(pathname)) {
      const rule = redirects.get(pathname);
      response.writeHead(rule.permanent ? 308 : 307, { Location: rule.destination }).end();
      return;
    }
    let filename;
    if (pathname === '/') filename = path.join(root, 'index.html');
    else if (pageRoutes.has(pathname)) filename = path.join(root, pageRoutes.get(pathname));
    else if (entryFiles.has(pathname)) filename = path.join(root, pathname.slice(1));
    else if (pathname.startsWith('/e4-test/')) {
      filename = path.resolve(e4Root, pathname.slice('/e4-test/'.length) || 'index.html');
      if (!filename.startsWith(`${e4Root}${path.sep}`) || path.extname(filename).toLowerCase() === '.gguf') {
        response.writeHead(403).end();
        return;
      }
    }
    else if (pathname.startsWith('/app/')) {
      filename = path.resolve(appRoot, pathname.slice('/app/'.length) || 'index.html');
      if (!filename.startsWith(`${appRoot}${path.sep}`)) {
        response.writeHead(403).end();
        return;
      }
    }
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
    for (const rule of vercelConfig.headers || []) {
      if (rule.source === pathname || (rule.source === '/e4-test/:path*' && pathname.startsWith('/e4-test/')) || (rule.source === '/app/:path*' && pathname.startsWith('/app/'))) {
        for (const header of rule.headers) headers[header.key] = header.value;
      }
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
  console.log(`AfriLearn is ready at http://localhost:${server.address().port}`);
  console.log('Press Ctrl+C to stop.');
});
