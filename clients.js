/* clients.js — the owner's client tracker on the site (/clients): the same list as the one on the Mac (agents repo,
   dashboard/clients.html). Sign-in is Google only and checked on the server. The Mac does what a button asks, within
   about 15 seconds, so the buttons are off while it sleeps. Deleting a service for good stays on the Mac. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';

const auth = getAuth(initializeApp({
  apiKey: 'AIzaSyAmGw6rcsBgqbWLV5CCxTrC-vf0Ex-TNxo', authDomain: 'northbound-c659f.firebaseapp.com',
  projectId: 'northbound-c659f', appId: '1:612391836995:web:8afbeee0b4bf6af5cc63f6',
}));
const $ = (id) => document.getElementById(id);
const GROUPS = { yes: 'Said yes or wrote back', gift: 'Free site is up', talking: 'Talking to us', emailed: 'Emailed, no answer yet', draft: 'Rough draft only', gone: 'Free site taken down' };
const LABEL = { yes: 'They said yes', unyes: 'Undo yes', down: 'Take it down', back: 'Put it back' };
let view = null, busy = false, svc = null, awake = false;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const say = (t, bad) => { $('said').textContent = t; $('said').className = bad ? 'bad' : ''; };

const ago = (n) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`);
/* Two taps to delete: the second within 5 seconds. */
function twice(b, ask, go) {
  const first = b.textContent;
  b.onclick = () => {
    if (b.classList.contains('sure')) return go();
    b.classList.add('sure'); b.textContent = ask;
    setTimeout(() => { if (b.isConnected && !busy) { b.classList.remove('sure'); b.textContent = first; } }, 5000);
  };
}

function rowOf(r) {
  const d = el('div', 'row'), img = el('img'), mid = el('div'), acts = el('div', 'acts');
  img.src = r.logo; img.alt = `Rough draft logo for ${r.name}`; img.loading = 'lazy';
  mid.append(el('strong', '', r.name), el('p', '', [r.city, r.now].filter(Boolean).join('. ')));
  if (r.why) mid.append(el('small', '', r.why));
  if (r.reached !== undefined) mid.append(el('small', '', `You reached out ${ago(r.reached)}`));
  if (r.url && r.url.startsWith('https://')) { const a = el('a', '', 'Open their site'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; mid.append(a); }
  if (r.sent) {
    const lab = el('label', 'sent'), box = el('input'); box.type = 'checkbox'; box.checked = r.sent.on; box.disabled = r.sent.sure || busy || !awake; box.className = r.sent.sure ? 'sure-sent' : '';
    box.setAttribute('aria-label', `Email sent with both versions: ${r.name}`);
    box.onchange = () => tap(r, box.checked ? 'sent' : 'unsent');
    lab.append(box, el('span', '', 'Email sent with both versions')); mid.append(lab);
    if (r.sent.note) mid.append(el('small', r.sent.warn ? 'warn' : '', r.sent.note));
  }
  for (const c of r.can) {
    const kill = c === 'down' && r.old, label = kill ? 'Kill it' : LABEL[c], b = el('button', c === 'yes' ? 'go' : kill ? 'kill' : '', label);
    if (c === 'down') twice(b, 'Sure? Tap again', () => tap(r, c)); else b.onclick = () => tap(r, c);
    b.setAttribute('aria-label', `${label}: ${r.name}`);
    b.disabled = busy || !awake;
    acts.append(b);
  }
  d.append(img, mid, acts);
  return d;
}
function draw() {
  const q = $('find').value.trim().toLowerCase(), list = $('list'), s = view.spots, n = (k) => view.rows.filter((r) => r.stage === k).length;
  $('lead').textContent = `${view.rows.length} businesses. ${n('yes')} said yes or wrote back. The ones worth the most to us are on top of each group. A free site with no answer in ${view.days} days comes down by itself.`;
  list.replaceChildren();
  for (const [k, title] of Object.entries(GROUPS)) {
    const rows = view.rows.filter((r) => r.stage === k && (!q || `${r.name} ${r.city}`.toLowerCase().includes(q)));
    if (!rows.length && (q || !['yes', 'gift'].includes(k))) continue;
    const sec = el('section', k), h = el('h2', '', `${title} `);
    h.append(el('span', '', String(rows.length))); sec.append(h);
    if (rows.length) sec.append(...rows.map(rowOf)); else sec.append(el('p', '', k === 'yes' ? 'Nobody yet. Press "They said yes" on a business and it turns green here. A business that writes back comes here by itself once Buddy has answered.' : 'None right now.'));
    list.append(sec);
  }
  if (!list.children.length) list.append(el('p', '', 'No business by that name.'));
}
function svcOf(s) {
  const d = el('div', 'svc'), mid = el('div');
  mid.append(el('strong', '', s.name), el('p', '', `${s.about}.`),
    el('small', '', `${s.host}${s.paid ? ', paid plan' : ''}${s.off ? ', switched off' : ''}. Made ${ago(s.age)}, last changed ${ago(s.idle)}. ${s.repo ? `Code: ${s.repo} on GitHub.` : 'Not linked to GitHub.'}`));
  d.append(mid);
  return d;
}
function drawServices() {
  const box = $('services'), old = svc.services.filter((s) => s.kill), rest = svc.services.filter((s) => !s.kill);
  $('plans').replaceChildren(...svc.plans.map((p) => { const d = el('div'); d.append(el('b', '', p.error ? '?' : `${p.left} left`), p.error ? `${p.host}: can't read it right now` : `${p.host} free plan, ${p.used} of ${p.total} used`); return d; }));
  const sec = el('section', 'gone');
  if (old.length) { const h = el('h2', '', `Services over ${svc.days} days old `); h.append(el('span', '', String(old.length))); sec.append(h, el('p', '', 'To delete one, open the tracker on your Mac.'), ...old.map(svcOf)); }
  if (rest.length) { const more = el('details'); more.append(el('summary', '', rest.every((s) => s.keep) ? `${rest.length} services you are keeping` : `${rest.length} services: keepers, or under ${svc.days} days old`), ...rest.map(svcOf)); sec.append(more); }
  box.replaceChildren(sec);
}

async function api(body) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch('/api/clients', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...body }) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong. Reload the page.'), { shown: true, code: j.code });
  return j;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let shown = '';
async function load(redo = false) {
  const j = await api({ action: 'list' }), seen = Date.parse(j.seen_at ?? '');
  awake = Date.now() - seen < 120_000;
  $('mac').textContent = awake ? 'Up to date.' : `Your Mac is asleep or offline${seen ? ` since ${new Date(seen).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}. The buttons work again when it wakes up.`;
  const same = view && shown === `${j.changed_at} ${awake}` && !redo;
  if (same) return; // nothing new: leave the page as he has it
  shown = `${j.changed_at} ${awake}`; view = j.clients; svc = j.services;
  if (view) draw(); else $('lead').textContent = 'Nothing here yet. Your Mac sends the list when it is on.';
  if (svc) drawServices();
}
async function tap(r, action) {
  if (busy) return;
  busy = true; document.querySelectorAll('.acts button, .sent input').forEach((b) => { b.disabled = true; });
  say(action === 'down' || action === 'back' ? 'Your Mac is working on it, this can take a minute.' : 'Sent to your Mac. This takes a few seconds.');
  let words = 'No answer from your Mac yet. Reload the page in a minute to see if it is done.', bad = true;
  try {
    const { id } = await api({ action: 'tap', key: r.key, tap: action });
    for (let n = 0; n < 60; n++) {
      await wait(3000);
      const j = await api({ action: 'result', id });
      if (!j?.done) continue;
      bad = !j.ok; words = j.ok ? `${r.name}: ${{ yes: 'marked as a yes', unyes: 'back where it was', down: 'taken down', back: 'back online', sent: 'ticked', unsent: 'not ticked any more' }[action]}.` : j.error || 'That did not work. Try again.';
      break;
    }
  } catch (e) { words = e.shown ? e.message : 'No internet connection. Reload the page and try again.'; }
  busy = false; say(words, bad);
  await load(true).catch(() => { if (view) draw(); });
}

/* Second tab: the sample sites, a private project shown at /samples. The server gives a 12-hour cookie first; #samples in
   the address keeps the tab open after a reload. */
async function tab(name) {
  const s = name === 'samples', f = $('samples');
  $('p-clients').hidden = s; $('p-samples').hidden = !s; document.body.classList.toggle('samples', s);
  $('t-clients').setAttribute('aria-selected', String(!s)); $('t-samples').setAttribute('aria-selected', String(s));
  history.replaceState(null, '', s ? '#samples' : location.pathname);
  if (!s) return;
  if (f.hidden) $('samplesaid').textContent = 'Opening.';
  try { await api({ action: 'samples' }); if (f.hidden) { f.src = '/samples'; f.hidden = false; } $('samplesaid').textContent = ''; $('samplesaid').hidden = true; }
  catch (e) { $('samplesaid').hidden = false; $('samplesaid').textContent = e.shown ? e.message : 'Can\'t open the samples. Check your internet and try again.'; }
}
$('t-clients').onclick = () => tab('clients'); $('t-samples').onclick = () => tab('samples');

function door(text) { document.body.classList.remove('samples'); $('inside').hidden = true; $('door').hidden = false; $('google').hidden = false; $('doorsaid').textContent = text; document.title = 'Private page'; }
async function enter() {
  if (!auth.currentUser) return door('Sign in to open it.');
  try { await load(true); $('door').hidden = true; $('inside').hidden = false; document.title = 'Client tracker'; if (location.hash === '#samples') void tab('samples'); }
  catch (e) { door(e.shown ? (e.code === 'private' ? 'This page is private. Sign in with the Google account that owns it.' : e.message) : 'Can\'t load it. Check your internet and reload the page.'); }
}
$('google').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); $('doorsaid').textContent = 'Opening.'; await enter(); }
  catch (e) { if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e?.code)) $('doorsaid').textContent = e?.code === 'auth/popup-blocked' ? 'Your browser blocked the Google window. Allow pop-ups for this page and try again.' : 'Google sign-in did not work. Try again.'; }
};
$('out').onclick = async () => { await api({ action: 'leave' }).catch(() => {}); await signOut(auth); $('samples').removeAttribute('src'); $('samples').hidden = true; view = svc = null; $('list').replaceChildren(); $('services').replaceChildren(); $('plans').replaceChildren(); door('Signed out.'); };
$('find').oninput = () => view && draw();
/* Fresh again when he comes back to the tab, and every 5 minutes while he looks (never in the middle of a tap). */
const again = () => { if (!busy && view && !document.hidden && !$('inside').hidden && !document.querySelector('.sure')) load().catch(() => {}); };
document.addEventListener('visibilitychange', again); setInterval(again, 300_000);
const stop = onAuthStateChanged(auth, () => { stop(); void enter(); });
