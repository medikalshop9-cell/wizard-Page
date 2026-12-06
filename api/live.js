import { sendApiError, sendJson, watchCommunityChanges } from './_store.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }

  let unsubscribe;
  let closed = false;
  let finish;
  let heartbeat;
  let lifetime;
  const completed = new Promise(resolve => { finish = resolve; });
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    unsubscribe?.();
    if (!res.writableEnded) res.end();
    finish();
  };
  const write = (event, value) => {
    if (!closed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);
  };

  try {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write('retry: 3000\n\n');
    res.on('close', close);
    lifetime = setTimeout(close, 45000);
    heartbeat = setInterval(() => {
      if (!closed) res.write(': heartbeat\n\n');
    }, 15000);

    unsubscribe = await watchCommunityChanges(
      revision => write('community', {
        version: revision.version,
        kind: revision.kind || 'community',
      }),
      () => {
        write('unavailable', { retry: true });
        close();
      }
    );
    if (closed) unsubscribe();
    await completed;
  } catch (error) {
    if (!res.headersSent) sendApiError(res, error);
    else write('unavailable', { retry: true });
    close();
  }
}
