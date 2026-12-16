// Firebase Authentication only. No Firestore, Analytics, or Admin credential.
async function loadFirebaseSdk(config) {
  const [appApi, authApi] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js'),
  ]);
  const app = appApi.initializeApp(config, 'afrilearn-adult-pilot');
  return { authApi, auth: authApi.initializeAuth(app, { persistence: authApi.inMemoryPersistence }) };
}

function errorMessage(error) {
  const messages = {
    'auth/email-already-in-use': 'This email is already registered. Sign in, or use Forgot password.',
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/invalid-credential': 'Email or password is incorrect. Try again, or create an account.',
    'auth/user-not-found': 'Email or password is incorrect. Try again, or create an account.',
    'auth/wrong-password': 'Email or password is incorrect. Try again, or create an account.',
    'auth/weak-password': 'Use a password with at least 12 characters.',
    'auth/password-does-not-meet-requirements': 'Choose a stronger password with at least 12 characters.',
    'auth/network-request-failed': 'Could not connect. Check your internet connection and try again.',
    'auth/too-many-requests': 'Too many attempts. Wait a few minutes before trying again.',
    'auth/user-disabled': 'This account is disabled. Contact the administrator.',
    'auth/operation-not-allowed': 'Email sign-in is not enabled for this app. Contact the administrator.',
    'auth/configuration-not-found': 'Account services are not configured. Contact the administrator.',
    'auth/unauthorized-domain': 'Account services are not configured for this website. Contact the administrator.',
    'auth/unauthorized-continue-uri': 'The email return address is not configured. Contact the administrator.',
  };
  if (messages[error?.code]) return messages[error.code];
  if (error instanceof TypeError) return 'Account services could not load. Check your connection, then try again.';
  return 'Could not complete the account request. Try again, or contact the administrator.';
}

export function setupAccounts({ window, document, loadSdk = loadFirebaseSdk }) {
  const $ = id => document.getElementById(id);
  const enabled = window.AFRILEARN_ACCOUNTS?.enabled === true;
  const status = (message, state = 'info') => {
    const element = $('online-status');
    element.textContent = message;
    element.dataset.state = state;
    if (state === 'success' || state === 'error') {
      element.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      element.focus?.({ preventScroll: true });
    }
  };
  const actions = ['signin', 'auth-toggle', 'logout', 'entry-back', 'resend-verification', 'reset-password'];
  let sdkPromise = null, busy = false, mode = 'login';

  function connect() {
    if (!sdkPromise) sdkPromise = loadSdk(window.AFRILEARN_PILOT.firebase).catch(error => {
      sdkPromise = null;
      throw error;
    });
    return sdkPromise;
  }
  function choose(next) {
    mode = next;
    const signup = next === 'signup';
    $('name-label').hidden = $('display-name').hidden = !signup;
    $('display-name').required = signup;
    $('password').autocomplete = signup ? 'new-password' : 'current-password';
    $('password').minLength = signup ? 12 : 1;
    $('password-help').hidden = !signup;
    $('auth-recovery').hidden = signup;
    $('auth-heading').textContent = $('signin').textContent = signup ? 'Create account' : 'Sign in';
    $('auth-toggle').textContent = signup ? 'Already registered? Sign in' : 'Create account instead';
    for (const id of actions) $(id).disabled = !enabled || busy;
    status(enabled ? 'Adult testing only. Online connection required.' : 'Online accounts are unavailable. You can continue as guest.');
  }
  window.AfriChooseAuth = choose;

  function session(active, name = '') {
    $('register').hidden = $('auth-heading').hidden = active;
    $('account-session').hidden = !active;
    $('continue-guest').hidden = active;
    window.AfriSetName(active ? (name || 'Member') : '');
    $('guest-reset').textContent = active ? 'Manage account' : 'End session';
    $('account-description').textContent = active ? 'Your online account is connected.' : 'Learn without an account.';
    if (!active) { $('consent').checked = false; choose('login'); }
  }
  function validEmail() {
    $('email').value = $('email').value.trim();
    if ($('email').checkValidity()) return true;
    status('Enter a valid email address.');
    $('email').reportValidity();
    return false;
  }
  function validCredentials(signup) {
    if (signup && !$('display-name').value.trim()) {
      status('Enter your name.'); $('display-name').focus(); return false;
    }
    if (!validEmail()) return false;
    if (!$('password').value || (signup && $('password').value.length < 12)) {
      status(signup ? 'Use a password with at least 12 characters.' : 'Enter your password.');
      $('password').focus(); return false;
    }
    if (!$('consent').checked) {
      status('Confirm that you are an adult taking part in the research pilot.');
      $('consent').focus(); return false;
    }
    return true;
  }
  const emailOptions = () => ({ url: new URL('./', window.location.href).href });
  async function run(action, message) {
    if (busy || !enabled) return;
    busy = true;
    for (const id of actions) $(id).disabled = true;
    status(message);
    try { await action(); }
    catch (error) { status(errorMessage(error), 'error'); }
    finally {
      busy = false;
      $('password').value = '';
      for (const id of actions) $(id).disabled = !enabled;
    }
  }

  $('auth-toggle').onclick = () => choose(mode === 'login' ? 'signup' : 'login');
  $('register').onsubmit = async event => {
    event.preventDefault();
    const signup = mode === 'signup';
    if (busy || !enabled || !validCredentials(signup)) return;
    const email = $('email').value, password = $('password').value, name = $('display-name').value.trim();
    await run(async () => {
      const { authApi, auth } = await connect();
      try {
        if (signup) {
          const { user } = await authApi.createUserWithEmailAndPassword(auth, email, password);
          // Successful account creation must remain clear if profile or email delivery fails.
          await authApi.updateProfile(user, { displayName: name }).catch(() => {});
          let deliveryError = null;
          try { await authApi.sendEmailVerification(user, emailOptions()); }
          catch (error) { deliveryError = error; }
          await authApi.signOut(auth);
          choose('login');
          status(deliveryError
            ? 'Account created, but the verification email could not be sent. Enter your password and use Resend verification. ' + errorMessage(deliveryError)
            : 'Account created. Verification link sent. Check your inbox and spam, then verify your email and sign in.', deliveryError ? 'error' : 'success');
          return;
        }
        const { user } = await authApi.signInWithEmailAndPassword(auth, email, password);
        await authApi.reload(user);
        if (!user.emailVerified) {
          await authApi.signOut(auth);
          status('Verify your email before signing in. Check your inbox and spam. To resend, enter your password again and choose Resend verification.');
          return;
        }
        if (!window.AfriResetSession()) {
          await authApi.signOut(auth);
          status('Finish the current activity or stop AI before signing in.');
          return;
        }
        session(true, user.displayName || 'Member');
        $('email').value = $('display-name').value = '';
        status('Signed in.');
        window.AfriEnterSession();
      } catch (error) {
        await authApi.signOut(auth).catch(() => {});
        throw error;
      }
    }, signup ? 'Creating your account…' : 'Signing in…');
  };

  $('resend-verification').onclick = async () => {
    if (busy || !enabled || !validCredentials(false)) return;
    const email = $('email').value, password = $('password').value;
    await run(async () => {
      const { authApi, auth } = await connect();
      try {
        const { user } = await authApi.signInWithEmailAndPassword(auth, email, password);
        await authApi.reload(user);
        if (user.emailVerified) status('Your email is already verified. Enter your password and select Sign in.');
        else {
          await authApi.sendEmailVerification(user, emailOptions());
          status('Verification link sent. Check your inbox and spam, verify your email, then sign in.', 'success');
        }
      } finally { await authApi.signOut(auth); }
    }, 'Sending verification email…');
  };
  $('reset-password').onclick = async () => {
    if (busy || !enabled || !validEmail()) return;
    const email = $('email').value;
    await run(async () => {
      const { authApi, auth } = await connect();
      try { await authApi.sendPasswordResetEmail(auth, email, emailOptions()); }
      catch (error) { if (error.code !== 'auth/user-not-found') throw error; }
      status('If this email has an account, a password reset link has been sent. Check your inbox and spam.', 'success');
    }, 'Requesting password reset…');
  };
  $('logout').onclick = async () => {
    if (!sdkPromise) return;
    await run(async () => {
      if (!window.AfriResetSession()) { status('Finish the current activity or stop AI first.'); return; }
      const { authApi, auth } = await connect();
      await authApi.signOut(auth);
      session(false);
      window.AfriWelcome();
    }, 'Signing out…');
  };
  choose(window.AfriEntryMode?.() || 'login');
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') setupAccounts({ window, document });
