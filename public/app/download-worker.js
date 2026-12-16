import { downloadE4 } from './e4/download.js';
let running = false;
self.onmessage = async event => {
  if (event.data?.type !== 'download-phone' || running) return;
  running = true;
  try {
    const result = await downloadE4({ report: progress => self.postMessage({type:'download-progress',...progress}) });
    self.postMessage({type:'downloaded',...result});
  } catch (error) {
    self.postMessage({type:'download-error',text:error?.name === 'QuotaExceededError'
      ? 'Not enough available website storage for E4. Free some space and try again. Completed chunks are kept.'
      : /integrity|storage|browser|E4 download/i.test(error.message || '') ? error.message
      : 'E4 download interrupted. Check your connection and tap Finish download. Completed chunks are kept.'});
  } finally { running = false; }
};
