import { E4, CACHE, ASSETS } from './model.js';
import { inspect } from './storage.js';
import { createEngine, LOAD } from './engine.js';
const $ = id => document.getElementById(id), started = performance.now();
let engine, saver, abort, ready = false, busy = false, saving = false;
const report = { model: E4, testBrowser: navigator.userAgent, physicalIPhone: /iPhone|iPad|iPod/.test(navigator.userAgent),
  engineMode: 'Forced Safari Asyncify compatibility, CPU only', loadParameters: LOAD, modelVerified: false, shellSaved: false,
  crossOriginIsolated, sharedArrayBuffer: typeof SharedArrayBuffer !== 'undefined', events: [], answers: [] };
function show() { $('report').textContent = JSON.stringify(report, null, 2); }
function status(text) { $('status').textContent = text; report.events.push({ seconds: Math.round((performance.now() - started) / 1000), text }); show(); }
function log(...parts) { $('log').textContent = ($('log').textContent + parts.map(part => typeof part === 'string' ? part : JSON.stringify(part)).join(' ') + '\n').slice(-18000); }
const logger = { debug: log, log, warn: log, error: log };
async function shellSaved() {
  const cache = await caches.open(CACHE);
  for (const asset of ASSETS) if (!(await cache.match(new URL(asset, location.href).href))?.ok) return false;
  return true;
}
async function refresh() {
  const saved = await inspect(); report.modelVerified = saved.verified; report.savedBytes = saved.bytes; report.shellSaved = await shellSaved();
  $('storage').textContent = saved.verified ? 'Original E4 verified and saved on this device.' : saved.bytes ? 'Partial or unverified E4: ' + (saved.bytes / 1e9).toFixed(2) + ' GB.' : 'E4 is not yet saved on this device.';
  $('save').disabled = busy || saving || saved.verified;
  $('start').disabled = busy || saving || ready || !saved.verified || !report.shellSaved;
  $('send').disabled = $('examples').disabled = !ready || busy;
  $('stop').disabled = !engine;
  show(); return saved;
}
async function save(type, file) {
  if (busy || saving) return;
  saving = true; $('progress').hidden = false; $('progress').value = 0; await refresh();
  status('Saving the original E4. This is a large 4.68 GB one-time transfer.');
  const worker = saver = new Worker('./store-worker.js', { type: 'module' });
  worker.onerror = () => { saving = false; worker.terminate(); status('Storage worker stopped. Saved bytes are retained.'); void refresh(); };
  worker.onmessage = async ({ data }) => {
    if (saver !== worker) return;
    if (data.type === 'progress') { $('progress').value = data.percent; $('status').textContent = data.phase + ' · ' + data.percent + '% · ' + (data.bytes / 1e9).toFixed(2) + ' GB'; }
    else {
      saving = false; worker.terminate(); saver = null; $('progress').hidden = true;
      if (data.type === 'saved') { report.receipt = data.receipt; status(data.reused ? 'Verified E4 was reused. No model download.' : 'E4 SHA-256 verified. Saving is complete.'); }
      else status(data.text);
      await refresh();
    }
  };
  worker.postMessage({ type, file });
}
async function start() {
  if (busy || ready) return;
  const saved = await refresh();
  if (!saved.verified || !report.shellSaved) { status('Save the original E4 and complete engine package first.'); return; }
  if (!crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') { status('E4 exceeds one WASM memory. HTTPS with COOP/COEP isolation and thread support is required.'); return; }
  busy = true; await refresh(); const begin = performance.now();
  status('Starting the saved E4 with the Safari CPU engine. No model URL is loaded.');
  try {
    engine = createEngine(logger); $('stop').disabled = false;
    await engine.loadModel([saved.file], LOAD);
    const info = engine.getLoadedContextInfo();
    const template = engine.getChatTemplate();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(template || ''));
    report.loadedChatTemplateSha256 = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
    report.chatTemplateMatches = report.loadedChatTemplateSha256 === E4.chatTemplateSha256;
    if (!report.chatTemplateMatches) throw Error('Loaded chat template does not match the E4 export.');
    report.context = { modelName: info.metadata['general.name'], architecture: info.metadata['general.architecture'], n_ctx: info.n_ctx, n_layer: info.n_layer, n_embd: info.n_embd, threads: engine.getNumThreads() };
    status('E4 loaded. Testing real inference before enabling chat…');
    const probe = await engine.createChatCompletion({ messages: [{ role: 'user', content: 'Reply with the word Ready.' }], max_tokens: 8, temperature: 0 });
    report.probe = probe?.choices?.[0]?.message?.content;
    if (!report.probe?.trim()) throw Error('E4 loaded but the inference probe returned no text.');
    report.loadSeconds = Number(((performance.now() - begin) / 1000).toFixed(2)); ready = true;
    status('E4 is ready. Original model and complete engine are saved for offline reopening.');
  } catch (error) {
    report.loadError = error.message; report.loadSeconds = Number(((performance.now() - begin) / 1000).toFixed(2));
    status('E4 could not start: ' + error.message);
    try { await engine?.exit(); } catch {} engine = null;
  } finally { busy = false; await refresh(); }
}
async function ask(prompt) {
  busy = true; await refresh(); $('answer').textContent = ''; abort = new AbortController();
  const begin = performance.now(); let first, finishReason, answer = '';
  status('E4 is answering locally…');
  try {
    const result = await engine.createChatCompletion({ messages: [{ role: 'system', content: 'You are AfriLearn, a helpful educational assistant. Follow the requested format and answer directly.' }, { role: 'user', content: prompt }],
      max_tokens: 256, temperature: 0, stream: true, abortSignal: abort.signal,
      onData: chunk => {
        const text = chunk.choices?.[0]?.delta?.content || '';
        if (text && first === undefined) first = performance.now(); answer += text;
        finishReason = chunk.choices?.[0]?.finish_reason || finishReason; $('answer').textContent = answer;
      } });
    if (!answer) answer = result?.choices?.[0]?.message?.content || '';
    $('answer').textContent = answer;
    report.answers.push({ prompt, answer, finishReason, firstTokenSeconds: first ? Number(((first - begin) / 1000).toFixed(2)) : null, totalSeconds: Number(((performance.now() - begin) / 1000).toFixed(2)), offline: !navigator.onLine });
    status(answer ? 'E4 answer complete.' : 'E4 returned no answer.');
  } catch (error) { report.answers.push({ prompt, error: error.message }); status('E4 generation stopped: ' + error.message); }
  finally { busy = false; await refresh(); }
}
$('identity').textContent = E4.name;
// The local source is deliberately private; deployed test pages accept a file
// chosen on the device instead of exposing the research weights publicly.
if (!['localhost','127.0.0.1'].includes(location.hostname) || location.pathname !== '/') {
  $('save').hidden = true;
  $('source-help').textContent = 'Choose your original E4 GGUF from Files using Import original GGUF. It stays on this device and is verified before use. After saving, reopen this installed page without internet.';
}
$('environment').textContent = 'Cross-origin isolation: ' + crossOriginIsolated + ' · threads: ' + (typeof SharedArrayBuffer !== 'undefined') + ' · Safari compatibility engine forced on every browser.';
$('save').onclick = () => { void navigator.storage?.persist?.(); void save('download'); };
$('import').onchange = event => { const file = event.target.files[0]; if (file) { void navigator.storage?.persist?.(); void save('import', file); } };
$('start').onclick = start;
$('stop').onclick = async () => { abort?.abort(); await engine?.exit(); engine = null; ready = busy = false; status('E4 stopped. Verified model files remain saved.'); await refresh(); };
$('chat').onsubmit = event => { event.preventDefault(); if (ready && !busy) void ask($('prompt').value.trim()); };
$('examples').onclick = async () => { for (const prompt of ['Write a four-line poem celebrating Africa. Return only the poem.', 'Write executable base R code to plot a histogram of c(2,3,3,4,5,6,6,6,8). Return only R code.', 'Explain why plants need sunlight in two simple sentences.']) { if (!ready) break; await ask(prompt); } };
try {
  if (!('serviceWorker' in navigator)) throw Error('Service workers are unavailable. Use HTTPS or localhost.');
  await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  await refresh(); status(report.modelVerified ? 'Original E4 is saved. Tap Start saved E4; no model download is needed.' : 'Save E4 once, then start it. Only the original verified GGUF is accepted.');
} catch (error) { status('Offline setup failed: ' + error.message); }
