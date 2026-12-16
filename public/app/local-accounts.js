import { accountVault, normalizePhone } from './local-vault.js';

export function setupLocalAccounts({ window, document, vault = accountVault(), schedule = fn => window.setTimeout(fn, 400), cancel = id => window.clearTimeout(id) }) {
  const $ = id => document.getElementById(id);
  let mode = 'login', active = null, busy = false, timer, saving = Promise.resolve();
  const status = message => { $('online-status').textContent = message; };
  function choose(next) {
    mode = next; const signup = next === 'signup';
    $('name-label').hidden = $('display-name').hidden = !signup;
    $('display-name').required = false;
    $('auth-heading').textContent = signup ? 'Create an offline account' : 'Sign in on this device';
    $('signin').textContent = signup ? 'Create account' : 'Sign in';
    $('auth-toggle').textContent = signup ? 'Already saved? Sign in' : 'Create account instead';
    $('password').minLength = signup ? 8 : 1;
    $('password').autocomplete = signup ? 'new-password' : 'current-password';
    $('password-help').textContent = signup ? 'At least 8 characters. Protects your saved learning on this device.' : 'Use the password you created on this device.';
    status('Works offline. Your phone number is a local account identifier. No SMS is sent.');
  }
  window.AfriChooseAuth = choose;
  function workspace() { return { chats: window.AfriChat?.export() || null, learning: window.AfriLearning?.export() || null }; }
  async function flush() {
    if (timer !== undefined) { cancel(timer); timer = undefined; }
    const account = active;
    if (account) saving = saving.catch(() => {}).then(() => vault.save(account, workspace()));
    try { await saving; } catch (error) { status(error.message); }
  }
  function changed() { if (!active) return; void flush(); }
  document.addEventListener('afri-workspace-change', changed);
  window.addEventListener?.('pagehide', () => { void flush(); });
  function session(account) {
    active = account;
    $('register').hidden = $('auth-heading').hidden = Boolean(account);
    $('account-session').hidden = !account;
    $('continue-guest').hidden = Boolean(account);
    window.AfriSetName(account ? account.name || 'Learner' : '');
    $('guest-reset').textContent = account ? 'Manage profile' : 'End session';
    $('account-description').textContent = account ? 'Your learning is saved on this device. No internet is needed to sign in.' : 'Create a local profile to save your learning, or continue as guest.';
    $('chat-retention').textContent = account ? 'Chats and progress are saved on this device.' : 'Guest chats stay in this session.';
    if (!account) choose('login');
  }
  async function enter(account) {
    if (!window.AfriResetSession()) throw Error('Finish the current activity or stop AI first.');
    session(account);
    window.AfriChat?.restore(account.workspace?.chats);
    window.AfriLearning?.restore(account.workspace?.learning);
    $('password').value = '';
    window.AfriEnterSession();
    await refresh();
  }
  async function run(action) {
    if (busy) return;
    busy = true; $('signin').disabled = $('auth-toggle').disabled = true;
    status(mode === 'signup' ? 'Saving your account on this device…' : 'Opening your saved account…');
    try { await action(); } catch (error) { status(error.message); }
    finally { busy = false; $('signin').disabled = $('auth-toggle').disabled = false; $('password').value = ''; }
  }
  async function refresh() {
    const list = $('saved-accounts'); list.replaceChildren();
    try {
      for (const row of await vault.list()) {
        const button = document.createElement('button'); button.type = 'button'; button.className = 'quiet';
        button.textContent = (row.name || 'Saved profile') + ' · •••' + row.phone.slice(-4);
        button.onclick = () => {
          if (row.trusted) void run(async () => enter(await vault.login({ phone: row.phone, remember: true })));
          else { window.AfriOpenAuth('login'); $('account-phone').value = row.phone; $('password').focus(); }
        };
        list.append(button);
      }
    } catch (error) { status(error.message); }
  }
  $('register').onsubmit = async event => {
    event.preventDefault();
    let phone;
    try { phone = normalizePhone($('account-phone').value, $('phone-country').value); }
    catch (error) { status(error.message); return; }
    const password = $('password').value;
    if (!password || (mode === 'signup' && password.length < 8)) { status('Enter a password with at least 8 characters.'); return; }
    const details = { phone, password, name: $('display-name').value, remember: $('remember-profile').checked };
    await run(async () => { await flush(); await enter(await (mode === 'signup' ? vault.create(details) : vault.login(details))); });
  };
  $('auth-toggle').onclick = () => choose(mode === 'signup' ? 'login' : 'signup');
  $('logout').onclick = async () => {
    if (window.AfriAI?.busy()) { status('Finish the current activity or stop AI first.'); return; }
    await flush();
    if (!window.AfriResetSession()) { status('Finish the current activity or stop AI first.'); return; }
    session(null); window.AfriWelcome(); await refresh();
  };
  window.AfriLocalAccounts = { refresh, flush, guest: async () => { await flush(); session(null); }, current: () => active ? { phone: active.phone, name: active.name } : null };
  session(null); void refresh();
  return { refresh, flush, current: () => active };
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') setupLocalAccounts({ window, document });
