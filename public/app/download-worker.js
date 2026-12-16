import { downloadPhoneFiles } from './model-files.js';
let running = false;
self.onmessage = async event => {
  if (event.data?.type !== 'download-phone' || running) return;
  running = true;
  try {
    let previous = -1, lastReport = 0;
    const result = await downloadPhoneFiles({ report: progress => {
      if (progress.percent !== previous || Date.now() - lastReport > 1000) { previous = progress.percent; lastReport = Date.now(); self.postMessage({ type: 'download-progress', ...progress }); }
    } });
    self.postMessage({ type: 'downloaded', ...result });
  } catch (error) {
    const storage = error?.name === 'QuotaExceededError' || error?.code === 'storage-unavailable';
    self.postMessage({ type: 'download-error', text: storage
      ? 'Not enough available website storage. Free some space or open AfriLearn in a normal Safari tab, then try again.'
      : 'Download did not finish. Check your connection and tap Try again. Completed files will be reused.' });
  } finally { running = false; }
};
