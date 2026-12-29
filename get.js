/* get.js — the /get page: sign in (Firebase Auth), link the license key, download the app (/api/app).
   The password goes to Google only. The settings below are public by design: they say which project, not who may
   do what (lib/account.ts checks every token on the server). */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  GoogleAuthProvider, createUserWithEmailAndPassword, getAuth, onAuthStateChanged,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, updatePassword,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';

const auth = getAuth(initializeApp({
  apiKey: 'AIzaSyAmGw6rcsBgqbWLV5CCxTrC-vf0Ex-TNxo', authDomain: 'northbound-c659f.firebaseapp.com',
  projectId: 'northbound-c659f', appId: '1:612391836995:web:8afbeee0b4bf6af5cc63f6',
}));
const $ = (id) => document.getElementById(id);
const VIEWS = ['signin', 'link', 'ready'];
const STEP = { signin: 0, link: 1, ready: 2 };
const HEAD = {
  signin: ['Get the Northbound app', 'Three short steps. You’ll need the license key from your Northbound email.'],
  link: ['Add your key', 'This ties your plan to your account. You only do it once.'],
  ready: ['You’re all set', 'Download the app and sign in.'],
};
let justClaimed = ''; // this visit's key, in memory only: Stripe's search takes a moment to see a new link
let linked = false;
let busy = false;

/* Straight from paying: Stripe sends them here with ?paid=<session>, and that adds the plan with no key to type. Kept for
   this tab only (a reload adds it again, which changes nothing), and out of the address bar. */
let paid = new URLSearchParams(location.search).get('paid') || sessionStorage.getItem('nb-paid') || '';
if (paid) { sessionStorage.setItem('nb-paid', paid); history.replaceState(null, '', location.pathname); }
if (paid) HEAD.signin = ['Thank you. Let’s get you set up', 'Your payment went through. Sign in, and your plan is added for you.'];
async function claimPaid() {
  for (let tries = 0; ; tries++) {
    try {
      await api('claim', { paid });
      linked = true; say(''); return;
    } catch (e) {
      if (e.api === 'not_yet' && tries < 6) { say('Setting up your plan…'); await new Promise((r) => setTimeout(r, 2500)); continue; }
      if (['unknown_payment', 'key_taken'].includes(e.api)) { paid = ''; sessionStorage.removeItem('nb-paid'); } // the license key still works
      throw e;
    }
  }
}

function say(text, bad = false) { $('msg').textContent = text; $('msg').classList.toggle('bad', bad); $('msg').hidden = !text; }
function show(view) {
  const changed = $(`v-${view}`).hidden;
  $('loading').hidden = true;
  for (const v of VIEWS) $(`v-${v}`).hidden = v !== view;
  [...$('steps').children].forEach((li, i) => { li.classList.toggle('on', i <= STEP[view]); if (i === STEP[view]) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  [$('title').textContent, $('lede').textContent] = HEAD[view];
  for (const el of document.querySelectorAll('.who')) el.textContent = auth.currentUser?.email ?? '';
  if (changed && view !== 'signin') $('title').focus();
}

const WORDS = {
  'auth/invalid-credential': 'That email and password don’t match. Try again, or use Forgot your password.',
  'auth/wrong-password': 'That email and password don’t match. Try again, or use Forgot your password.',
  'auth/invalid-email': 'That doesn’t look like an email address.',
  'auth/missing-email': 'Type your email first.',
  'auth/weak-password': 'Please use at least 8 characters for the password.',
  'auth/too-many-requests': 'Too many tries. Please wait a few minutes.',
  'auth/network-request-failed': 'No internet connection. Check it and try again.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this page and try again.',
  'auth/requires-recent-login': 'For your safety, please sign out and sign in again, then set the password.',
  'auth/user-disabled': 'This account is switched off. Write to support@northbound-dev.com.',
};
const QUIET = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
const words = (e) => WORDS[e?.code] ?? (e?.shown ? e.message : 'Something went wrong. Please try again in a minute.');

/** Run one step: buttons off while it works, and one plain sentence when it fails. */
async function step(fn) {
  if (busy) return;
  busy = true; say('');
  const buttons = [...document.querySelectorAll('button')];
  for (const b of buttons) b.disabled = true;
  try { await fn(); } catch (e) { if (!QUIET.includes(e?.code)) say(words(e), true); }
  finally { busy = false; for (const b of buttons) b.disabled = false; }
}

async function api(action, extra = {}) {
  const token = await auth.currentUser.getIdToken();
  let r;
  try { r = await fetch('/api/app', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, token, ...extra }) }); }
  catch { throw Object.assign(new Error(WORDS['auth/network-request-failed']), { shown: true }); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(body.error || 'Something went wrong. Please try again in a minute.'), { shown: true, api: body.code });
  return body;
}

const hasPassword = () => auth.currentUser.providerData.some((p) => p.providerId === 'password');
function showLink() {
  $('keyfield').hidden = linked; $('key').required = !linked;
  $('newpwfield').hidden = hasPassword(); $('newpw').required = !hasPassword();
  $('link-user').value = auth.currentUser.email ?? '';
  show('link');
}
/** Where this person is: no plan yet, no password yet, or ready. Nobody is asked to confirm their email: that mail
    landed in spam and locked people out, and it protected nothing (the key does; see lib/account.ts). */
async function route() {
  const u = auth.currentUser;
  if (!u) { linked = false; justClaimed = ''; show('signin'); return; }
  if (paid && !linked) try { await claimPaid(); } catch (e) { showLink(); throw e; }
  if (!linked) {
    try { await api('signin'); linked = true; } catch (e) { if (e.api !== 'no_plan') { showLink(); throw e; } }
  }
  if (linked && hasPassword()) show('ready'); else showLink();
}

$('google').addEventListener('click', () => step(async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, p);
  await route();
}));
$('f-email').addEventListener('submit', (ev) => { ev.preventDefault(); void step(async () => {
  const email = $('email').value.trim(), pw = $('pw').value;
  // One form for both: a new email makes an account, a known one signs in.
  try { await createUserWithEmailAndPassword(auth, email, pw); }
  catch (e) { if (e?.code !== 'auth/email-already-in-use') throw e; await signInWithEmailAndPassword(auth, email, pw); }
  $('pw').value = '';
  await route();
}); });
$('forgot').addEventListener('click', () => step(async () => {
  const email = $('email').value.trim();
  if (!email) { $('email').focus(); throw { code: 'auth/missing-email' }; }
  // Never say whether an address has an account: the answer below is the same either way.
  try { await sendPasswordResetEmail(auth, email, { url: `${location.origin}/get` }); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
  say('If that email has an account, a link to choose a new password is on its way.');
}));
$('f-link').addEventListener('submit', (ev) => { ev.preventDefault(); void step(async () => {
  if (!linked) {
    const key = $('key').value;
    await api('claim', { key });
    linked = true; justClaimed = key; $('key').value = '';
  }
  if (!hasPassword()) {
    await updatePassword(auth.currentUser, $('newpw').value);
    $('newpw').value = '';
  }
  await route();
}); });
$('download').addEventListener('click', () => step(async () => {
  const file = await api('download', paid ? { paid } : justClaimed ? { key: justClaimed } : {});
  say(`Your download has started. When it’s done, open ${file.name}.`);
  location.assign(file.url);
}));
for (const b of document.querySelectorAll('.out')) b.addEventListener('click', () => step(async () => { await signOut(auth); await route(); }));

const isMac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2; // an iPad says "Mac" too
$('onmac').hidden = !isMac; $('offmac').hidden = isMac;

const stop = onAuthStateChanged(auth, () => { stop(); void step(route); });
