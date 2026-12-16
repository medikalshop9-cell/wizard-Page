const operations = {
  verifyEmail: 'VERIFY_EMAIL', resetPassword: 'PASSWORD_RESET', recoverEmail: 'RECOVER_EMAIL',
  verifyAndChangeEmail: 'VERIFY_AND_CHANGE_EMAIL', revertSecondFactorAddition: 'REVERT_SECOND_FACTOR_ADDITION',
};

export function parseEmailLink(value, pageUrl, config) {
  let url;
  try { url = new URL(value, pageUrl); } catch { throw { code: 'auth/invalid-action-code' }; }
  const allowed = new Set([new URL(pageUrl).origin, 'https://' + config.authDomain, 'https://' + config.projectId + '.web.app']);
  const mode = url.searchParams.get('mode'), code = url.searchParams.get('oobCode');
  if (!allowed.has(url.origin) || !Object.hasOwn(operations, mode) || !code || code.length > 2048) throw { code: 'auth/invalid-action-code' };
  return { mode, code };
}

async function loadFirebaseSdk(config) {
  const [appApi, authApi] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),
  ]);
  const app = appApi.initializeApp(config, 'afrilearn-email-action');
  return { authApi, auth: authApi.initializeAuth(app, { persistence: authApi.inMemoryPersistence }) };
}

export async function setupEmailAction({ window, document, loadSdk = loadFirebaseSdk }) {
  const $ = id => document.getElementById(id);
  const config = window.AFRILEARN_PILOT.firebase;
  let busy = false, pendingReset = null, sdkPromise = null;
  const status = (text, state = 'info') => {
    $('action-status').textContent = text; $('action-status').dataset.state = state;
    if (state !== 'info') $('action-status').focus({ preventScroll: true });
  };
  const clearUrl = () => window.history.replaceState(null, '', window.location.pathname);
  function failure(error) {
    $('action-heading').textContent = 'We could not complete this link';
    const messages = {
      'auth/expired-action-code': 'This link has expired. Return to AfriLearn and request a fresh link.',
      'auth/invalid-action-code': 'This link is invalid or has already been used. Return to AfriLearn to sign in or request a fresh link.',
      'auth/user-disabled': 'This account is disabled. Contact the administrator.',
      'auth/user-not-found': 'This account is no longer available. Return to AfriLearn.',
      'auth/weak-password': 'Choose a stronger password with at least 12 characters.',
      'auth/password-does-not-meet-requirements': 'Choose a stronger password with at least 12 characters.',
    };
    status(messages[error?.code] || 'Could not connect to account services. Check your connection and try the link again.', 'error');
    $('link-form').hidden = false;
  }
  function connect() {
    if (!sdkPromise) sdkPromise = loadSdk(config).catch(error => { sdkPromise = null; throw error; });
    return sdkPromise;
  }
  async function execute(action) {
    if (busy) return;
    busy = true; pendingReset = null;
    $('open-link').disabled = true;
    $('link-form').hidden = $('reset-form').hidden = true;
    $('action-heading').textContent = 'Checking your link…';
    status('Please keep this page open.');
    try {
      const { authApi, auth } = await connect();
      const info = await authApi.checkActionCode(auth, action.code);
      if (info.operation !== operations[action.mode]) throw { code: 'auth/invalid-action-code' };
      if (action.mode === 'resetPassword') {
        pendingReset = { authApi, auth, code: action.code };
        $('action-heading').textContent = 'Choose a new password';
        status('Your reset link is valid. Enter your new password below.');
        $('reset-form').hidden = false;
        $('new-password').focus();
        return;
      }
      await authApi.applyActionCode(auth, action.code);
      const success = {
        verifyEmail: ['Email verified', 'Your email is verified. Return to AfriLearn and sign in.'],
        recoverEmail: ['Email restored', 'Your previous email address has been restored. Return to AfriLearn to sign in.'],
        verifyAndChangeEmail: ['Email updated', 'Your new email address is verified. Return to AfriLearn and sign in.'],
        revertSecondFactorAddition: ['Security change reversed', 'The second factor was removed. Return to AfriLearn and review your account.'],
      }[action.mode];
      $('action-heading').textContent = success[0]; status(success[1], 'success'); clearUrl();
    } catch (error) { failure(error); }
    finally { busy = false; $('open-link').disabled = false; }
  }
  $('link-form').onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    try {
      const action = parseEmailLink($('email-link').value.trim(), window.location.href, config);
      $('email-link').value = '';
      await execute(action);
    } catch (error) { failure(error); }
  };
  $('reset-form').onsubmit = async event => {
    event.preventDefault();
    if (busy || !pendingReset) return;
    const password = $('new-password').value;
    if (password.length < 12) { status('Use a password with at least 12 characters.', 'error'); $('new-password').focus(); return; }
    if (password !== $('confirm-password').value) { status('The passwords do not match.', 'error'); $('confirm-password').focus(); return; }
    busy = true; $('save-password').disabled = true;
    status('Saving your new password…');
    try {
      await pendingReset.authApi.confirmPasswordReset(pendingReset.auth, pendingReset.code, password);
      pendingReset = null; $('reset-form').hidden = true;
      $('action-heading').textContent = 'Password updated';
      status('Your password has been updated. Return to AfriLearn and sign in.', 'success'); clearUrl();
    } catch (error) { failure(error); }
    finally {
      busy = false; $('save-password').disabled = false;
      $('new-password').value = $('confirm-password').value = '';
    }
  };
  const params = new URL(window.location.href).searchParams;
  if (!params.has('mode') && !params.has('oobCode')) {
    $('action-heading').textContent = 'Open your AfriLearn email link';
    status('If the link in your email will not open, copy the full link and paste it here.');
    $('link-form').hidden = false;
  } else {
    try { await execute(parseEmailLink(window.location.href, window.location.href, config)); }
    catch (error) { failure(error); }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') void setupEmailAction({ window, document });
