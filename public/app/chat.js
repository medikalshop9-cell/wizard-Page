(() => {
'use strict';
const $ = id => document.getElementById(id);
let worker = null, ready = false, busy = false, loading = false, history = [], pending = null, activeModel = null, quizPending = null;
let loadTimer = null, lastLoadActivity = 0, autoRestore = false;
const preferenceKey = 'afrilearn-ai-preference-v1';
const iosDevice = globalThis.AfriModelOptions.isIOS(typeof navigator === 'undefined' ? {} : navigator);
function phoneDefaults() {
  $('model-choice').value = 'phone'; $('model-dtype').value = 'q8'; $('engine').value = 'wasm';
  $('custom-model-fields').hidden = true;
}
function preference() {
  return { selection: $('model-choice').value, id: $('model-id').value, revision: $('model-revision').value, dtype: $('model-dtype').value, device: $('engine').value };
}
function remember(phase) {
  try { window.localStorage?.setItem(preferenceKey, JSON.stringify({ ...preference(), phase, resume: phase === 'ready' })); } catch {}
}
function stopLoadTimer() { if (loadTimer !== null) clearInterval(loadTimer); loadTimer = null; }
let threads=[],current=null;
function recent(){const list=$('recents');list.replaceChildren();for(const t of [...threads].reverse()){const b=document.createElement('button');b.type='button';b.textContent=t.messages.find(m=>m.role==='user')?.content.slice(0,55)||'New chat';b.title=b.textContent;b.setAttribute('aria-current',String(t===current));b.disabled=busy;b.onclick=()=>{if(busy)return;current=t;history=t.messages;draw();window.AfriView('chat');};list.append(b);}}
function draw(){for(const el of $('messages').querySelectorAll('.message'))el.remove();$('welcome').hidden=history.length>0;for(const m of history)add(m.role,m.content);recent();}
function newChat(){current=null;history=[];pending=null;draw();$('prompt').value='';resizePrompt();}
function resizePrompt(){const p=$('prompt');p.style.height='auto';p.style.height=Math.min(p.scrollHeight,120)+'px';}
$('prompt').addEventListener('input',resizePrompt);$('prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!$('send').disabled)$('chat-form').requestSubmit();}});
const status = text => { $('ai-status').textContent = text; $('chat-status').textContent = text; };
function controls(){ $('send').disabled = !ready || busy; $('enable-ai').disabled = busy || ready || !$('model-choice').value; for(const id of ['engine','model-choice','model-id','model-revision','model-dtype'])$(id).disabled=busy||ready||($('model-choice').value==='phone'&&['engine','model-dtype'].includes(id)); $('switch-model').hidden=!ready; $('switch-model').disabled=busy; $('stop').hidden = !busy; $('cancel-ai').hidden = !loading; $('clear-chat').disabled = busy; $('open-ai').hidden=ready; recent();document.dispatchEvent(new Event('afri-ai-state')); }
function add(role,text){ $('welcome').hidden=true; const el=document.createElement('div');el.className='message '+role;if(role==='assistant')globalThis.AfriFormat.render(el,text);else el.textContent=text;$('messages').append(el);$('messages').scrollTop=$('messages').scrollHeight;return el; }
function fail(text){ stopLoadTimer(); loading=false; remember('stopped'); if(quizPending){const job=quizPending;quizPending=null;job.reject(Error(text));} activeModel=null; if(worker)worker.terminate(); worker=null;ready=false;busy=false;if(pending){history.pop();pending=null;if(!history.length){threads=threads.filter(t=>t!==current);current=null;history=[];}draw();} $('ai-setup').hidden=false;status(text);controls(); }
function showSize(){ $('size-hint').textContent=globalThis.AfriModelOptions.sizeHint($('model-choice').value,$('model-dtype').value); }
$('model-choice').onchange=()=>{ if($('model-choice').value==='phone')phoneDefaults(); $('custom-model-fields').hidden=$('model-choice').value!=='custom'; showSize(); controls(); };
$('model-dtype').onchange=showSize;
$('switch-model').onclick=()=>{if(busy)return;fail('Choose another AI size. Existing downloads may remain cached.');};
async function enableAI(restoring = false) {
  if (busy || ready) return;
  let model;
  try { model = globalThis.AfriModelOptions.resolve($('model-choice').value, $('model-id').value, $('model-revision').value, $('model-dtype').value, $('engine').value); }
  catch (error) { status(error.message); return; }
  busy = loading = true;
  remember('loading');
  controls();
  status(restoring ? 'Restoring saved AI. Cached files will be reused…' : 'Checking saved files and preparing AI…');
  lastLoadActivity = Date.now();
  stopLoadTimer();
  loadTimer = setInterval(() => {
    const idle = Date.now() - lastLoadActivity;
    if (idle > 180000) fail('AI did not finish starting. Saved files are kept. Try Small, Q4 and CPU.');
    else if (idle > 30000) status('Still starting AI. Keep this page open, or cancel and try CPU. Saved files are kept.');
  }, 15000);
  try {
    const activeWorker = worker = new Worker('./chat-worker.js', { type: 'module' });
    activeWorker.onerror = event => {
      if (worker !== activeWorker) return;
      event.preventDefault?.();
      fail('AI could not start. Saved files are kept. Try CPU mode or another browser.');
    };
    activeWorker.onmessageerror = () => {
      if (worker === activeWorker) fail('The AI connection stopped. Saved files are kept. Enable AI to retry.');
    };
    activeWorker.onmessage = event => {
      if (worker !== activeWorker) return;
      const message = event.data;
      lastLoadActivity = Date.now();
      if (message.type === 'progress') status(message.text);
      else if (message.type === 'ready') {
        stopLoadTimer();
        ready = true; busy = loading = false;
        if (message.usedFallback) $('engine').value = 'wasm';
        remember('ready');
        $('ai-setup').hidden = true;
        activeModel = globalThis.AfriModelOptions.sizeLabel($('model-choice').value) + ' ready · ' + (message.device || 'CPU');
        status(activeModel);
        controls();
        if (!$('view-settings').hidden) { window.AfriView('chat'); $('prompt').focus(); }
      } else if (message.type === 'answer') {
        if (!pending) return;
        history.push({ role: 'assistant', content: message.text });
        add('assistant', message.text);
        pending = null; busy = false;
        status(activeModel || 'AI ready'); controls();
      } else if (message.type === 'quiz-result' || message.type === 'quiz-error') {
        if (!quizPending) return;
        const job = quizPending; quizPending = null; busy = false;
        status(activeModel || 'AI ready'); controls();
        if (message.type === 'quiz-result') job.resolve(message.row);
        else job.reject(Error(message.text));
      } else if (message.type === 'error') fail(message.text);
    };
    activeWorker.postMessage({ type: 'load', model });
  } catch { fail('AI could not start. Saved files are kept. Try another browser or device.'); }
}
$('enable-ai').onclick = () => enableAI();
$('cancel-ai').onclick = () => fail('Loading cancelled. Saved files are kept. Enable AI to continue.');
document.addEventListener('afri-session-enter', () => {
  if (autoRestore && !ready && !busy) { autoRestore = false; void enableAI(true); }
});
$('chat-form').onsubmit=e=>{e.preventDefault();if(!ready||busy)return;const q=$('prompt').value.trim();if(!q)return;if(/(?:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:\+?\d[\s().-]*){9,}|\b(?:password|private key|credit card number)\b)/i.test(q)){status('Please remove private information before sending.');return;}if(!current){current={messages:history};threads.push(current);if(threads.length>30)threads.shift();}add('user',q);$('prompt').value='';resizePrompt();history.push({role:'user',content:q});pending=q;busy=true;controls();status('Thinking…');worker.postMessage({type:'ask',history:history.slice(-7)});};
$('stop').onclick=()=>fail('Stopped. Enable AI to continue.');
$('clear-chat').onclick=()=>{if(busy)return;newChat();window.AfriView('chat');$('prompt').focus();};document.addEventListener('afri-session-reset',()=>{threads=[];newChat();});
globalThis.AfriAI={available:()=>ready&&!busy, busy:()=>busy, question:(subject,seen)=>new Promise((resolve,reject)=>{if(!ready||busy){reject(Error('AI unavailable'));return;}quizPending={resolve,reject};busy=true;controls();status('Preparing practice…');worker.postMessage({type:'quiz',subject,seen});})};
try {
  const saved = JSON.parse(window.localStorage?.getItem(preferenceKey) || 'null');
  if (saved) {
    globalThis.AfriModelOptions.resolve(saved.selection, saved.id, saved.revision, saved.dtype, saved.device);
    $('model-choice').value = saved.selection;
    $('model-id').value = saved.id || '';
    $('model-revision').value = saved.revision || 'main';
    $('model-dtype').value = saved.dtype;
    $('engine').value = saved.device;
    $('custom-model-fields').hidden = saved.selection !== 'custom';
    showSize();
    if (iosDevice && saved.selection !== 'phone') {
      phoneDefaults(); showSize(); remember('stopped');
      status('The larger AI can exceed iPhone memory. Phone AI is selected instead. Choose Enable AI once; an interrupted load will not restart automatically.');
    } else {
      autoRestore = saved.resume === true && saved.phase !== 'loading';
      if (saved.phase === 'loading') status('The last AI startup was interrupted. It will not retry automatically. Saved files are kept; choose Enable AI to retry.');
      else if (autoRestore) status('Your saved AI will reopen when you continue.');
    }
  } else if (iosDevice) {
    phoneDefaults(); showSize(); status('Phone AI is selected for iPhone/iPad. Choose Enable AI to start.');
  }
} catch {}
if (iosDevice) for (const option of $('model-choice').querySelectorAll('option')) if (['small','medium'].includes(option.value)) option.disabled = true;
controls();
})();
