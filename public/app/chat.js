import './model-options.js';
import { PHONE_BYTES } from './model-files.js';
import { inspectOfflinePackage, prepareOffline } from './offline.js';

export function setupChat({ window, document, navigator = {}, Worker = window.Worker,
  inspectFiles = () => inspectOfflinePackage(window.caches),
  saveOffline = () => prepareOffline({ serviceWorker: navigator.serviceWorker, cacheStorage: window.caches }),
  now = () => Date.now(),
  timers = { setInterval: (fn, ms) => window.setInterval(fn, ms), clearInterval: id => window.clearInterval(id) } }) {
  const $ = id => document.getElementById(id), options = globalThis.AfriModelOptions;
  const mobile = options.isIOS(navigator) || /Android|Mobile/i.test(navigator.userAgent || '') || Boolean(window.matchMedia?.('(max-width:760px)')?.matches);
  const preferenceKey = 'afrilearn-ai-preference-v1';
  let saved = null;
  try { saved = JSON.parse(window.localStorage?.getItem(preferenceKey) || 'null'); } catch {}
  let phase = 'checking', detail = '', downloaded = false, offlineReady = false, storageAvailable = true, percent = 0, savedBytes = 0;
  let worker = null, downloader = null, runId = 0, ready = false, generating = false;
  let timer = null, activity = 0, queued = null, pending = null, partial = null, partialText = '';
  let history = [], threads = [], current = null, entered = false;
  const phone = () => $('model-choice').value === 'phone';
  const setupBusy = () => ['checking','downloading','starting'].includes(phase);
  const size = Math.ceil(PHONE_BYTES / 1000000);
  function phoneDefaults() { $('model-choice').value = 'phone'; $('model-dtype').value = 'q8'; $('engine').value = 'wasm'; $('custom-model-fields').hidden = true; }
  function remember(next) {
    try { window.localStorage?.setItem(preferenceKey, JSON.stringify({
      selection: $('model-choice').value, id: $('model-id').value, revision: $('model-revision').value,
      dtype: $('model-dtype').value, device: $('engine').value, phase: next, resume: next === 'ready',
    })); } catch {}
  }
  function stopTimer() { if (timer !== null) timers.clearInterval(timer); timer = null; }
  function recent() {
    $('recents').replaceChildren();
    for (const thread of [...threads].reverse()) {
      const button = document.createElement('button'); button.type = 'button';
      button.textContent = thread.messages.find(message => message.role === 'user')?.content.slice(0, 55) || 'New chat';
      button.disabled = generating || setupBusy(); button.setAttribute('aria-current', String(thread === current));
      button.onclick = () => { if (generating || setupBusy()) return; current = thread; history = thread.messages; draw(); window.AfriView('chat'); };
      $('recents').append(button);
    }
  }
  function render() {
    const titles = { checking: 'Preparing offline app…', idle: !phone() ? 'AI setup' : downloaded ? offlineReady ? 'Downloaded — ready to start' : 'Finish offline setup' : savedBytes ? 'Download incomplete' : 'AI not downloaded', downloading: 'Downloading AI · ' + percent + '%', starting: phone() ? 'Downloaded — starting AI' : 'Starting selected AI', ready: 'Ready to chat', error: downloaded ? 'Downloaded — AI is not running' : 'Setup needs attention' };
    $('ai-state-card').dataset.state = phase;
    $('ai-state-label').textContent = titles[phase];
    $('ai-storage-status').textContent = !phone() ? 'Files are managed by the selected model.' : !storageAvailable ? 'Website storage is unavailable.' : downloaded ? 'AI model: saved. Offline app: ' + (offlineReady ? 'saved.' : 'not saved yet.') : savedBytes ? 'Partly downloaded · ' + Math.floor(savedBytes / 1000000) + ' of ' + size + ' MB saved.' : 'Not downloaded · about ' + size + ' MB for AI, plus 12 MB for the offline app.';
    $('ai-status').textContent = detail;
    $('ai-download-progress').hidden = phase !== 'downloading';
    $('ai-download-progress').value = percent;
    $('ai-setup').hidden = ready;
    $('desktop-ai-options').hidden = mobile;
    $('ai-setup-help').textContent = phone() ? 'Connect once to save AI and the offline app. Then reopen and chat without internet. Use this same browser or installed app.' : 'The selected model will load using its existing browser cache.';
    $('enable-ai').disabled = setupBusy();
    $('enable-ai').textContent = phone() ? !storageAvailable ? 'Check device storage' : downloaded ? offlineReady ? 'Start AI' : 'Finish offline setup' : savedBytes ? 'Finish download' : 'Download for offline use' : 'Start selected AI';
    $('cancel-ai').hidden = !['downloading','starting'].includes(phase);
    $('switch-model').hidden = mobile || !ready;
    $('ai-open-chat').hidden = !ready;
    for (const id of ['model-choice','model-id','model-revision','model-dtype','engine']) $(id).disabled = generating || setupBusy() || ready || (phone() && ['model-dtype','engine'].includes(id));
    $('open-ai').hidden = ready;
    $('open-ai').textContent = setupBusy() ? 'View AI setup' : downloaded ? 'Start AI' : 'Download AI';
    // Send opens setup or starts saved AI when needed; it never silently blocks.
    $('send').disabled = generating;
    $('send').textContent = ready ? '↑' : 'Set up AI';
    $('send').classList.toggle('needs-setup', !ready);
    $('send').title = generating ? 'AI is answering' : ready ? 'Send message' : 'Open AI setup';
    $('stop').hidden = !generating;
    $('clear-chat').disabled = generating || setupBusy();
    const chatState = generating ? (partialText ? 'AI is answering…' : 'Thinking…') : ready ? 'AI ready · You can send a message.' : phase === 'downloading' ? 'Downloading AI · ' + percent + '%' : phase === 'starting' ? 'AI is downloaded. Starting it now…' : downloaded ? 'AI is downloaded. Tap Send or Start AI to begin.' : 'Download AI to start chatting.';
    $('chat-status').textContent = chatState + (queued && !ready ? ' Your message is kept until AI is ready.' : '') + (phase === 'error' ? ' ' + detail : '');
    recent(); document.dispatchEvent(new Event('afri-ai-state'));
  }
  function setPhase(next, message) { phase = next; detail = message; render(); }
  function format(element, text) { element.replaceChildren(); if (window.AfriFormat) window.AfriFormat.render(element, text); else element.textContent = text; }
  function add(role, text) {
    $('welcome').hidden = true;
    const element = document.createElement('div'); element.className = 'message ' + role;
    if (role === 'assistant') format(element, text); else element.textContent = text;
    $('messages').append(element); $('messages').scrollTop = $('messages').scrollHeight; return element;
  }
  function draw() { for (const element of $('messages').querySelectorAll('.message')) element.remove(); $('welcome').hidden = history.length > 0; for (const message of history) add(message.role, message.content); recent(); }
  function resizePrompt() { $('prompt').style.height = 'auto'; $('prompt').style.height = Math.min($('prompt').scrollHeight, 120) + 'px'; }
  function newChat() { current = null; history = []; pending = queued = partial = null; partialText = ''; $('prompt').value = ''; resizePrompt(); draw(); }
  function changed() { document.dispatchEvent(new Event('afri-workspace-change')); }
  window.AfriChat = {
    export: () => ({ threads: threads.map(thread => ({ messages: thread.messages.map(message => ({ role: message.role, content: message.content })) })), current: threads.indexOf(current) }),
    restore: data => {
      threads = Array.isArray(data?.threads) ? data.threads.slice(-30).map(thread => ({ messages: Array.isArray(thread.messages) ? thread.messages.filter(message => ['user','assistant'].includes(message?.role) && typeof message.content === 'string').slice(-100).map(message => ({ role: message.role, content: message.content.slice(0, 6000) })) : [] })) : [];
      current = threads[data?.current] || threads.at(-1) || null; history = current?.messages || []; draw();
    },
  };
  async function checkFiles(id = runId) {
    if (!phone()) return;
    const result = await inspectFiles();
    if (id !== runId || !phone()) return result;
    downloaded = result.downloaded; offlineReady = result.offlineReady === true; storageAvailable = result.available; savedBytes = result.savedBytes || 0; render(); return result;
  }
  function restoreDraft() {
    if (partial) partial.remove(); partial = null; partialText = '';
    if (pending) { if (!$('prompt').value) $('prompt').value = pending; if (history.at(-1)?.role === 'user') history.pop(); pending = null; draw(); }
  }
  function fail(message) {
    ++runId; stopTimer();
    downloader?.terminate(); downloader = null; worker?.terminate(); worker = null;
    ready = generating = false; restoreDraft(); remember('stopped');
    if (quizJob) { quizJob.reject(Error(message)); quizJob = null; }
    setPhase('error', message);
    void checkFiles();
  }
  function startTimer(kind) {
    stopTimer(); activity = now();
    timer = timers.setInterval(() => {
      if (now() - activity > (kind === 'download' ? 120000 : 90000)) fail(kind === 'download' ? 'The download stopped receiving data. Tap the download button to continue. Completed files are kept.' : kind === 'reply'
        ? 'AI did not answer in time. Your message is kept. Tap Send to try again.'
        : 'AI is downloaded but could not finish starting. Tap Start AI to retry without downloading it again.');
    }, 10000);
  }
  let quizJob = null;
  function startRuntime() {
    if (generating || ['downloading','starting'].includes(phase)) return;
    if (phone() && !downloaded) { setPhase('idle', 'Download AI first. Your message will stay here.'); return; }
    if (phone() && !offlineReady) { setPhase('idle', 'The model is saved, but the offline app is incomplete. Tap Finish offline setup; your model will be reused.'); return; }
    let model;
    try { model = options.resolve($('model-choice').value, $('model-id').value, $('model-revision').value, $('model-dtype').value, $('engine').value); }
    catch (error) { fail(error.message); return; }
    const id = ++runId;
    ready = false; remember('starting'); setPhase('starting', 'Opening saved AI files. This is startup, not another model download.');
    startTimer('startup');
    try {
      const active = worker = new Worker('./chat-worker.js', { type: 'module' });
      active.onerror = event => { if (worker === active) { event.preventDefault?.(); fail('The AI could not start. Saved files are kept. Tap Start AI to retry.'); } };
      active.onmessageerror = () => { if (worker === active) fail('AI stopped responding. Saved files are kept. Tap Start AI to retry.'); };
      active.onmessage = event => {
        if (worker !== active || id !== runId) return;
        activity = now(); const message = event.data;
        if (message.type === 'progress') {
          detail = phone() ? message.phase === 'warming' ? 'Checking that AI can answer before opening chat…' : 'Starting AI from the files saved on this device…' : message.text; render();
        } else if (message.type === 'ready') {
          stopTimer(); ready = true; if (message.usedFallback) $('engine').value = 'wasm';
          remember('ready'); setPhase('ready', phone() ? 'AI is running on this device. The app and AI are saved for offline use.' : 'AI is running. You can chat now.');
          if (!$('view-settings').hidden) window.AfriView('chat');
          const question = queued; queued = null;
          if (question && $('prompt').value.trim() === question) sendQuestion(question);
          else $('prompt').focus();
        } else if (message.type === 'token' && pending) {
          partialText += message.text;
          if (!partial) partial = add('assistant', '');
          format(partial, partialText); $('messages').scrollTop = $('messages').scrollHeight; render();
        } else if (message.type === 'answer' && pending) {
          stopTimer(); history.push({ role: 'assistant', content: message.text });
          if (partial) format(partial, message.text); else add('assistant', message.text);
          partial = pending = null; partialText = ''; generating = false; render();
          changed();
        } else if (['quiz-result','quiz-error'].includes(message.type) && quizJob) {
          stopTimer(); const job = quizJob; quizJob = null; generating = false; render();
          if (message.type === 'quiz-result') job.resolve(message.row); else job.reject(Error(message.text));
        } else if (message.type === 'error') fail(message.text);
      };
      active.postMessage({ type: 'load', model, cachedOnly: phone() });
    } catch { fail('This browser could not start AI. Use a current Safari or Chrome version and try again.'); }
  }
  function startDownload() {
    const id = ++runId; percent = 0; remember('downloading');
    setPhase('downloading', 'Saving AI to this device. Keep this page open.');
    startTimer('download');
    try {
      const active = downloader = new Worker('./download-worker.js', { type: 'module' });
      active.onerror = event => { if (downloader === active) { event.preventDefault?.(); fail('Download interrupted. Tap Download AI to continue. Completed files are kept.'); } };
      active.onmessage = event => {
        if (downloader !== active || id !== runId) return;
        activity = now(); const message = event.data;
        if (message.type === 'download-progress') {
          percent = message.percent; savedBytes = message.savedBytes ?? savedBytes;
          setPhase('downloading', Math.min(size, Math.floor(message.downloadedBytes / 1000000)) + ' of ' + size + ' MB received. Keep this page open while files are saved.');
        } else if (message.type === 'downloaded') {
          stopTimer(); active.terminate(); downloader = null;
          void (async () => {
            await checkFiles(id); if (id !== runId) return;
            if (!downloaded) { fail('The files could not be saved. Check available website storage and try again.'); return; }
            remember('downloaded'); phase = 'idle'; startRuntime();
          })();
        } else if (message.type === 'download-error') fail(message.text);
      };
      active.postMessage({ type: 'download-phone' });
    } catch { fail('Downloads are unavailable in this browser. Open AfriLearn in a normal Safari tab.'); }
  }
  async function beginSetup() {
    if (generating || ['downloading','starting'].includes(phase)) { window.AfriView('settings'); return; }
    if (phone()) {
      const id = ++runId;
      setPhase('checking', 'Saving the offline app and AI engine. Existing model files will be reused…');
      try { await saveOffline(); } catch (error) { if (id === runId) fail(error.message); return; }
      if (id !== runId) return;
      // Request retention where supported; rejection does not erase the package.
      void navigator.storage?.persist?.().catch(() => {});
      await checkFiles(id);
      if (!storageAvailable) { setPhase('error', 'Cannot access website storage. Open a normal Safari tab or allow website storage, then try again.'); return; }
      if (!offlineReady) { fail('The offline app is not saved yet. Connect once and tap Finish offline setup. Existing model files are kept.'); return; }
      if (!downloaded) { startDownload(); return; }
    }
    phase = 'idle'; startRuntime();
  }
  function sendQuestion(question) {
    if (!ready || generating || !worker) return;
    if (!current) { current = { messages: history }; threads.push(current); if (threads.length > 30) threads.shift(); }
    add('user', question); history.push({ role: 'user', content: question }); pending = question;
    $('prompt').value = ''; resizePrompt(); generating = true; partialText = ''; partial = null;
    startTimer('reply'); render();
    try { worker.postMessage({ type: 'ask', history: history.slice(-7) }); } catch { fail('The AI connection stopped. Your message is kept. Tap Send to retry.'); }
  }
  $('chat-form').onsubmit = async event => {
    event.preventDefault(); if (generating) return;
    const question = $('prompt').value.trim(); if (!question) return;
    if (/(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?\d[\s().-]*){9,}|\b(?:password|private key|credit card number)\b)/i.test(question)) { $('chat-status').textContent = 'Please remove private information before sending.'; return; }
    if (ready) { sendQuestion(question); return; }
    queued = question; window.AfriView('settings'); render();
    await initialized;
    if (phone() && downloaded && !setupBusy()) startRuntime();
    else $('enable-ai').focus();
  };
  $('prompt').addEventListener('input', resizePrompt);
  $('prompt').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); if (!generating) $('chat-form').requestSubmit(); } });
  $('enable-ai').onclick = beginSetup;
  $('open-ai').onclick = () => { window.AfriView('settings'); $('enable-ai').focus(); };
  $('ai-open-chat').onclick = () => { window.AfriView('chat'); $('prompt').focus(); };
  $('cancel-ai').onclick = () => { queued = null; fail('Setup cancelled. Completed download files are kept. Tap the setup button to continue.'); };
  $('stop').onclick = () => { queued = null; fail('AI stopped. Your message is kept. Tap Send to start again.'); };
  $('clear-chat').onclick = () => { if (!generating && !setupBusy()) { newChat(); changed(); window.AfriView('chat'); $('prompt').focus(); } };
  document.addEventListener('afri-session-reset', () => { threads = []; newChat(); });
  $('model-choice').onchange = () => {
    if (phone()) phoneDefaults();
    $('custom-model-fields').hidden = $('model-choice').value !== 'custom';
    $('size-hint').textContent = options.sizeHint($('model-choice').value, $('model-dtype').value);
    void resetSelection();
  };
  $('model-dtype').onchange = () => { $('size-hint').textContent = options.sizeHint($('model-choice').value, $('model-dtype').value); };
  async function resetSelection() {
    ++runId; downloaded = false; ready = false; remember('stopped');
    if (phone()) { setPhase('checking', 'Checking saved files…'); await checkFiles(); }
    setPhase('idle', downloaded ? 'The download is already saved. Tap Start AI.' : 'Tap the button below to set up AI.');
  }
  $('switch-model').onclick = () => { queued = null; fail('Choose another model. Saved files are kept.'); $('desktop-ai-options').open = true; };
  window.AfriAI = {
    available: () => ready && !generating, busy: () => generating || setupBusy(),
    question: (subject, seen) => new Promise((resolve, reject) => {
      if (!ready || generating || !worker) { reject(Error('AI unavailable')); return; }
      quizJob = { resolve, reject }; generating = true; startTimer('reply'); render();
      worker.postMessage({ type: 'quiz', subject, seen });
    }),
  };
  phoneDefaults();
  if (!mobile && saved) {
    try {
      options.resolve(saved.selection, saved.id, saved.revision, saved.dtype, saved.device);
      $('model-choice').value = saved.selection; $('model-id').value = saved.id || '';
      $('model-revision').value = saved.revision || 'main'; $('model-dtype').value = saved.dtype; $('engine').value = saved.device;
      if (phone()) phoneDefaults();
    } catch {}
  }
  const interrupted = ['loading','starting','downloading'].includes(saved?.phase);
  $('desktop-ai-options').hidden = mobile;
  $('size-hint').textContent = options.sizeHint($('model-choice').value, $('model-dtype').value);
  render();
  const initialized = (async () => {
    if (phone()) await checkFiles();
    setPhase(storageAvailable ? 'idle' : 'error', !storageAvailable ? 'Website storage is unavailable. Use a normal Safari tab and try again.' : interrupted ? 'The last setup was interrupted. Completed files are kept; tap the button below to continue.' : downloaded ? 'Your AI download is saved. Tap Start AI to begin.' : 'Tap Download AI once. The app will save the files and start AI automatically.');
  })();
  document.addEventListener('afri-session-enter', () => {
    if (entered) return; entered = true;
    void initialized.then(() => {
      if (saved?.phase === 'ready' && saved.resume && !interrupted && (phone() ? downloaded && offlineReady && saved.selection === 'phone' : true) && phase === 'idle') startRuntime();
    });
  });
  return { initialized };
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') setupChat({ window, document, navigator: globalThis.navigator });
