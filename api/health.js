import { checkBackendHealth, sendApiError, sendJson } from './_store.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method not allowed.' });
    return;
  }
  try { sendJson(res, 200, await checkBackendHealth()); }
  catch (error) { sendApiError(res, error); }
}
