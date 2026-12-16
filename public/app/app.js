'use strict';
const $=id=>document.getElementById(id);
const pages={chat:'Prototype assistant',wizard:'Wizard',settings:'Settings',progress:'My progress',history:'Learning history',revision:'My revision',account:'Account'};
const mobile=matchMedia('(max-width:760px)');
function menu(open){$('shell').classList.toggle('nav-closed',!open);$('menu').setAttribute('aria-expanded',String(open));$('scrim').hidden=!open||!mobile.matches;}
menu(!mobile.matches);mobile.addEventListener('change',()=>menu(!mobile.matches));$('menu').onclick=()=>menu($('shell').classList.contains('nav-closed'));$('close-menu').onclick=()=>menu(false);$('scrim').onclick=()=>menu(false);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mobile.matches)menu(false);});
function view(name,mode){if(!Object.hasOwn(pages,name))return;for(const id of Object.keys(pages))$('view-'+id).hidden=id!==name;for(const b of document.querySelectorAll('[data-view]')){if(b.dataset.view===name&&(!b.dataset.mode||b.dataset.mode===(mode||'practice')))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}$('page-title').textContent=pages[name];$('research-notice').hidden=name!=='chat';if(name==='wizard'&&!$('wizard-form').hidden&&!$('generate').disabled)$('quiz-time').value=mode==='drill'?'60':'0';if(mobile.matches)menu(false);if(['progress','history','revision'].includes(name))renderLearning();}
window.AfriView=view;
for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',()=>view(b.dataset.view,b.dataset.mode));$('open-ai').onclick=()=>view('settings');$('continue-guest').onclick=()=>window.AfriEnterSession?.();
let records=[];function text(tag,value){const el=document.createElement(tag);el.textContent=value;return el;}
function renderLearning(){const p=$('progress-data'),h=$('history-data'),r=$('revision-data');p.replaceChildren();h.replaceChildren();r.replaceChildren();for(const subject of globalThis.AfriQuiz?.subjects||[]){const all=records.flatMap(x=>x.items).filter(x=>x.subject===subject);const row=text('div','');row.className='progress-row';row.append(text('strong',subject),text('span',all.length?`${all.filter(x=>x.match).length}/${all.length} key matches`:'No practice yet'));p.append(row);}if(!records.length)h.append(text('p','No practice in this session.'));for(const rec of [...records].reverse()){const row=text('div',`${rec.score}/${rec.items.length} key matches · ${rec.answered} answered`);row.className='progress-row';h.append(row);}const missed=records.flatMap(x=>x.items).filter(x=>!x.match);if(!missed.length)r.append(text('p','No questions to review.'));for(const q of missed.slice(-30)){const row=text('div','');row.className='review-item';row.append(text('strong',q.question),text('p',q.source+' answer key: '+q.answer));r.append(row);}}
document.addEventListener('afri-practice-complete',e=>{records.push(e.detail);if(records.length>100)records.shift();renderLearning();document.dispatchEvent(new Event('afri-workspace-change'));});
window.AfriLearning={export:()=>({records}),restore:data=>{records=Array.isArray(data?.records)?data.records.filter(record=>Array.isArray(record?.items)).slice(-100):[];renderLearning();}};
function resetSession(){if(globalThis.AfriAI?.busy()||$('generate').disabled||!$('quiz-play').hidden)return false;document.dispatchEvent(new Event('afri-session-reset'));records=[];renderLearning();return true;}
let signedIn=false;window.AfriResetSession=resetSession;window.AfriSetName=name=>{signedIn=Boolean(name);$('account-name').textContent=name||'Guest';$('welcome').querySelector('h1').textContent=name?`Hello, ${name}!`:'Learning without limits.';$('welcome').querySelector('p').textContent=name?'Learning without limits.':'What would you like to learn today?';};
$('guest-reset').onclick=()=>{if(signedIn){view('account');return;}if(confirm('End this session and clear chats and practice?')){if(resetSession()){window.AfriWelcome?.();}else alert('Finish the current activity or stop AI first.');}};
let deferred;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferred=e;$('install').hidden=false;});const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);if(ios&&!navigator.standalone)$('install').hidden=false;$('install').addEventListener('click',async()=>{if(deferred){await deferred.prompt();deferred=null;$('install').hidden=true;}else $('install-help').hidden=false;});
if('serviceWorker' in navigator){
  let previousController=navigator.serviceWorker.controller,refreshing=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!previousController){previousController=navigator.serviceWorker.controller;return;}
    if(refreshing)return;
    // Upgrade the welcome screen before an account or message has been entered.
    // Active learning sessions keep their state until the next normal reopen.
    const typing=[...document.querySelectorAll('#entry-auth input')].some(input=>input.value);
    if(!$('entry').hidden&&!typing){refreshing=true;location.reload();}
  });
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
    if(navigator.onLine)void registration.update().catch(()=>{});
  }).catch(()=>{});
}
