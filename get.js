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
const VIEWS = ['signin', 'confirm', 'link', 'ready'];
const STEP = { signin: 0, confirm: 0, link: 1, ready: 2 };
const HEAD = {
  signin: ['Get the Northbound app', 'Three short steps. You’ll need the license key from your Northbound email.'],
  confirm: ['Check your email', 'Type the code we sent you, then we carry on.'],
  link: ['Add your key', 'This ties your plan to your account. You only do it once.'],
  ready: ['You’re all set', 'Download the app and sign in.'],
};
let justClaimed = ''; // this visit's key, in memory only: Stripe's search takes a moment to see a new link
let linked = false;
let proof = ''; // the server's word that the typed code was right; only the claim needs it
let busy = false;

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
  'auth/user-disabled': 'This account is switched off. Write to hello@northbound-dev.com.',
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
  finally { busy = false; for (const b of buttons) b.disabled = false; cool(); }
}

/* "Send it again" rests for 45 seconds after a code goes out, and says so. */
let coolUntil = 0, cooling = 0;
function cool() {
  clearTimeout(cooling);
  const left = Math.ceil((coolUntil - Date.now()) / 1000);
  if (left > 0) $('resend').disabled = true; else if (!busy) $('resend').disabled = false;
  $('resend').textContent = left > 0 ? `Send it again (${left})` : 'Send it again';
  if (left > 0) cooling = setTimeout(cool, 1000);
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
/** Where this person is: not confirmed, no plan yet, no password yet, or ready. */
async function route() {
  const u = auth.currentUser;
  if (!u) { linked = false; justClaimed = ''; proof = ''; coolUntil = 0; show('signin'); return; }
  if (!linked) {
    try { await api('signin'); linked = true; } catch (e) { if (e.api !== 'no_plan') { showLink(); throw e; } }
  }
  if (!linked && !u.emailVerified && !proof) { show('confirm'); if (!coolUntil) await sendCode(); return; }
  if (linked && hasPassword()) show('ready'); else showLink();
}
async function sendCode() { await api('sendcode'); coolUntil = Date.now() + 45_000; }

async function google() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(auth, p);
  await route();
}

for (const id of ['google', 'google2']) $(id).addEventListener('click', () => step(google));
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
$('resend').addEventListener('click', () => step(async () => { await sendCode(); $('code').focus(); say('Sent. It can take a minute, and it may land in spam.'); }));
$('f-code').addEventListener('submit', (ev) => { ev.preventDefault(); void step(async () => {
  proof = (await api('confirm', { code: $('code').value })).proof;
  $('code').value = '';
  await route();
}); });
$('f-link').addEventListener('submit', (ev) => { ev.preventDefault(); void step(async () => {
  if (!linked) {
    const key = $('key').value;
    await api('claim', { key, ...(proof ? { proof } : {}) });
    linked = true; justClaimed = key; $('key').value = '';
  }
  if (!hasPassword()) {
    // Not linkWithCredential: Firebase then marks a Google account's email as unconfirmed again (seen 2026-12-24).
    await updatePassword(auth.currentUser, $('newpw').value);
    $('newpw').value = '';
  }
  await route();
}); });
$('download').addEventListener('click', () => step(async () => {
  const file = await api('download', justClaimed ? { key: justClaimed } : {});
  say(`Your download has started (${file.name}).`);
  location.assign(file.url);
}));
for (const b of document.querySelectorAll('.out')) b.addEventListener('click', () => step(async () => { await signOut(auth); await route(); }));

const isMac = /Mac/.test(navigator.platform) && navigator.maxTouchPoints < 2; // an iPad says "Mac" too
$('onmac').hidden = !isMac; $('offmac').hidden = isMac;

const stop = onAuthStateChanged(auth, () => { stop(); void step(route); });
