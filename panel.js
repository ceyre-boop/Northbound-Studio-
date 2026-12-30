/* panel.js — the owner's Mac control panel on the site (/panel). Sign-in is Google only and checked on the server.
   The Mac does what a button asks within about 10 seconds, so the buttons are off while it sleeps or is offline. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { GoogleAuthProvider, getAuth, onAuthStateChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';

const auth = getAuth(initializeApp({
  apiKey: 'AIzaSyAmGw6rcsBgqbWLV5CCxTrC-vf0Ex-TNxo', authDomain: 'northbound-c659f.firebaseapp.com',
  projectId: 'northbound-c659f', appId: '1:612391836995:web:8afbeee0b4bf6af5cc63f6',
}));
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const say = (t, bad) => { $('said').textContent = t; $('said').className = bad ? 'bad' : ''; };
let view = null, busy = false, awake = false, open = new Set();

async function api(body) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch('/api/panel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...body }) }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'That did not work.'), { status: r.status });
  return j;
}
/* Two taps for anything that switches many things: the second within 5 seconds. */
function twice(b, ask, go) {
  const first = b.textContent;
  b.onclick = () => {
    if (b.classList.contains('sure')) { b.classList.remove('sure'); b.textContent = first; return go(); }
    b.classList.add('sure'); b.textContent = ask;
    setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.textContent = first; } }, 5000);
  };
}
function sw(label, on, act) {
  const b = el('button', 'sw', on ? 'On' : 'Off'); b.type = 'button'; b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', `${label} is ${on ? 'on. Turn off' : 'off. Turn on'}`); b.disabled = busy || !awake; b.onclick = act; return b;
}
function draw() {
  const s = view && view.state, ago = view && view.seen_at ? Math.round((Date.now() - new Date(view.seen_at)) / 1000) : null;
  awake = ago !== null && ago < 90;
  $('mac').textContent = awake ? 'Connected to your Mac.' : ago === null ? 'Your Mac has not reported in yet.' : `Your Mac has been quiet for ${ago < 3600 ? `${Math.round(ago / 60)} min` : `${Math.round(ago / 3600)} h`} (asleep or offline). The buttons come back when it does.`;
  $('mac').className = awake ? '' : 'bad';
  $('kill').disabled = busy || !awake; $('restore').disabled = busy || !awake || !s?.killed;
  $('groups').replaceChildren(...(s?.groups || []).map((g) => {
    const d = el('details'), sum = el('summary', '', `${g.group} `), acts = el('div', 'acts');
    sum.append(el('span', '', `${g.on} of ${g.total} on`)); d.open = open.has(g.group);
    d.ontoggle = () => { d.open ? open.add(g.group) : open.delete(g.group); };
    for (const [tap, label] of [['group_off', `Stop all of ${g.group}`], ['group_on', `Start ${g.group}`]]) {
      const b = el('button', '', label); b.type = 'button'; b.disabled = busy || !awake; twice(b, 'Sure? Tap again', () => press(tap, g.group, label)); acts.append(b);
    }
    d.append(sum, acts, ...[...g.items].sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name)).map((i) => {
      const row = el('div', 'row'), name = el('span', '', i.name);
      if (i.on && !i.running) name.append(el('small', '', 'On, waiting for its time'));
      row.append(name, sw(i.name, i.on, () => press(i.on ? 'off' : 'on', i.id, i.name)));
      return row;
    }));
    return d;
  }));
}
async function load() { view = await api({ action: 'read' }); draw(); }
async function press(tap, target, label) {
  busy = true; draw(); say(`${label}: sent to your Mac.`);
  try {
    const { id } = await api({ action: 'tap', tap, target });
    let r = { done: false };
    for (let i = 0; i < 90 && !r.done; i++) { await new Promise((ok) => setTimeout(ok, 2000)); r = await api({ action: 'result', id }); }
    if (!r.done) say(`${label}: no answer yet. Check again in a minute.`, true);
    else if (!r.ok) say(`${label}: ${r.error || 'that did not work.'}`, true);
    else say(`${label}: done.`);
    await load();
  } catch (e) { say(e.message, true); }
  busy = false; draw();
}
twice($('kill'), 'Sure? This stops everything', () => press('kill', undefined, 'Stop everything'));
twice($('restore'), 'Sure? Tap again', () => press('restore', undefined, 'Bring it back'));

let timer = 0;
async function enter() {
  if (!auth.currentUser) { $('doorsaid').textContent = 'Sign in to open it.'; $('google').hidden = false; return; }
  try {
    await load(); $('door').hidden = true; $('inside').hidden = false; document.title = 'Your Mac';
    timer ||= setInterval(() => { if (!busy && !document.hidden) load().catch((e) => say(e.message, true)); }, 10_000);
  } catch (e) { $('doorsaid').textContent = e.message; $('google').hidden = false; }
}
$('google').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); $('doorsaid').textContent = 'Opening.'; await enter(); } catch { $('doorsaid').textContent = 'Sign-in did not finish. Try again.'; }
};
$('out').onclick = async () => { await signOut(auth); location.reload(); };
const stop = onAuthStateChanged(auth, () => { stop(); void enter(); });
