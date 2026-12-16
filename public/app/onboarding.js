(() => {
'use strict';
const $=id=>document.getElementById(id);
const online=$('online-account'), home=$('view-account');
let authMode='login';
function showChoices(){ $('entry-choices').hidden=false; $('saved-accounts').hidden=false; $('entry-auth').hidden=true; home.append(online); $('password').value=''; void window.AfriLocalAccounts?.refresh(); }
function welcome(){ $('shell').hidden=true; $('shell').inert=true; $('entry').hidden=false; $('splash').hidden=true; $('entry-card').hidden=false; showChoices(); $('entry-signup').focus(); }
function enter(){ home.append(online); $('entry').hidden=true; $('shell').hidden=false; $('shell').inert=false; window.AfriView('chat'); document.dispatchEvent(new Event('afri-session-enter')); }
function auth(next){authMode=next; $('entry-choices').hidden=true; $('saved-accounts').hidden=true; $('entry-auth').hidden=false; $('entry-auth-slot').append(online); window.AfriChooseAuth?.(next); $('account-phone').focus();}
window.AfriWelcome=welcome;window.AfriEnterSession=enter;window.AfriOpenAuth=auth;window.AfriEntryMode=()=>authMode;
$('entry-signup').onclick=()=>auth('signup'); $('entry-login').onclick=()=>auth('login'); $('entry-back').onclick=showChoices;
$('entry-guest').onclick=async()=>{await window.AfriLocalAccounts?.guest();window.AfriResetSession();window.AfriSetName('');enter();};
// A fixed UTC calendar means the same message is selected on every device on the same day.
const messages = [
  {
    "text": "Learning without limits.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "“We face neither East nor West: we face forward.”",
    "credit": "Kwame Nkrumah · Ghana"
  },
  {
    "text": "AI for every learner, wherever they are.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "“The future of Africa hinges on its youth.”",
    "credit": "King Mohammed VI · Morocco"
  },
  {
    "text": "Every question is a step towards a better future.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "“Education is the most powerful weapon which you can use to change the world.”",
    "credit": "Nelson Mandela · South Africa"
  },
  {
    "text": "From Africa, for every corner of the world.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "Equip young people with skills for the digital economy.",
    "credit": "Inspired by Mahamudu Bawumia · Ghana"
  },
  {
    "text": "No learner should be left behind by the AI revolution.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "“Let’s make Africa the workshop of the world”.",
    "credit": "Akinwumi Adesina · Nigeria"
  },
  {
    "text": "Knowledge is for everyone, not just the connected.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "Young people are vital to building our nations.",
    "credit": "Inspired by John Evans Atta Mills · Ghana"
  },
  {
    "text": "Learn today. Create tomorrow.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "Education should build knowledge and integrity.",
    "credit": "Inspired by Jerry John Rawlings · Ghana"
  },
  {
    "text": "Africa’s potential begins with the opportunity to learn.",
    "credit": "AfriLearn · Our mission"
  },
  {
    "text": "The future belongs to curious minds.",
    "credit": "AfriLearn · Our mission"
  }
];
function messageForDay(now = Date.now()) {
  const day = Math.floor(now / 86400000);
  return messages[((day % messages.length) + messages.length) % messages.length];
}
function startSplash() {
  const splash = $('splash'), card = $('entry-card');
  const chosen = messageForDay();
  const chars = Array.from(chosen.text);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const typed = $('splash-typed');
  $('splash-accessible').textContent = chosen.text;
  $('splash-credit').textContent = chosen.credit;
  const started = performance.now();
  const duration = 2000;
  let frame;
  function type(now) {
    const n = Math.min(chars.length, Math.max(1, Math.floor((now-started)/duration*chars.length)));
    typed.textContent = chars.slice(0,n).join('');
    if (n < chars.length) frame = requestAnimationFrame(type);
    else typed.classList.add('typing-done');
  }
  if (reduced) { typed.textContent = chosen.text; typed.classList.add('typing-done'); }
  else frame = requestAnimationFrame(type);
  // Two seconds of typing, 3.2 seconds of reading, then a smooth 800ms crossfade.
  // Reduced-motion users see a static message until the end.
  setTimeout(() => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    typed.textContent = chosen.text;
    typed.classList.add('typing-done');
    card.hidden = false; card.inert = true;
    splash.classList.add('splash-exit');
  }, reduced ? 6000 : 5200);
  setTimeout(() => { card.inert = false; welcome(); }, 6000);
}
window.addEventListener('DOMContentLoaded',startSplash,{once:true});
})();
