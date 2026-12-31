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
const say = (t, bad) => { for (const id of ['said', 'repeatsaid', 'hotsaid']) { $(id).textContent = t; $(id).className = bad ? 'bad' : ''; } };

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
  for (const x of r.did || []) mid.append(el('small', '', x));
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
    if (c === 'send') continue; // the Send button is with the email itself, under First emails
    const kill = c === 'down' && r.old, label = kill ? 'Kill it' : LABEL[c], b = el('button', c === 'yes' ? 'go' : kill ? 'kill' : '', label);
    if (c === 'down') twice(b, 'Sure? Tap again', () => tap(r, c)); else b.onclick = () => tap(r, c);
    b.setAttribute('aria-label', `${label}: ${r.name}`);
    b.disabled = busy || !awake;
    acts.append(b);
  }
  d.append(img, mid, acts);
  return d;
}
/* First emails (the owner, 2026-12-28): each one as it would go out right now, put together on the Mac from the newest
   script. Send is there once nothing is missing, and it sends what is shown here: the press carries the email's
   fingerprint, and the Mac refuses an email that changed since. */
function mailOf(r) {
  const m = r.mail, d = el('div', 'row mail'), img = el('img'), mid = el('div'), acts = el('div', 'acts');
  const on = m.at ? new Date(m.at).toLocaleDateString([], { month: 'long', day: 'numeric' }) : '';
  img.src = r.logo; img.alt = `Rough draft logo for ${r.name}`; img.loading = 'lazy';
  mid.append(el('strong', '', r.name), el('p', '', [r.city, m.state === 'sent' ? `Sent ${on}` : m.state === 'ready' ? 'Ready to send' : m.text ? 'Written, not ready to send' : 'No email yet'].filter(Boolean).join('. ') + '.'));
  for (const w of m.why) mid.append(el('small', 'warn', w));
  if (m.text) {
    const box = el('details'), pre = el('pre');
    pre.textContent = m.text;
    box.append(el('summary', '', m.state === 'sent' ? 'Read what went out' : 'Read the email'), el('small', '', `To: ${m.to || 'no address yet'}`), el('small', '', `From: ${m.from}`), el('small', '', `Subject: ${m.subject}`), pre);
    if (m.state !== 'sent' && m.draft) mid.append(el('small', 'warn', 'Claude wrote this one from their own website. Read it before you send it.'));
    if (m.state !== 'sent' && m.note) mid.append(el('small', '', m.note));
    /* Send sits under the words, so it can only be pressed with the email open in front of him. */
    if (m.state === 'ready' && r.can.includes('send')) {
      const b = el('button', 'go', 'Send this email');
      b.setAttribute('aria-label', `Send this first email to ${r.name}`); b.disabled = busy || !awake;
      twice(b, `Send to ${m.to}? Tap again`, () => tap(r, `send:${m.print}`)); box.append(b);
    }
    mid.append(box);
  }
  d.append(img, mid, acts);
  return d;
}
function drawMails(q) {
  const all = view.rows.filter((r) => r.mail), rows = all.filter((r) => !q || `${r.name} ${r.city}`.toLowerCase().includes(q));
  if (!all.length) return $('mails').replaceChildren();
  const of = (list, f) => list.filter((r) => f(r.mail)), ready = of(rows, (m) => m.state === 'ready'), sent = of(rows, (m) => m.state === 'sent'), written = of(rows, (m) => m.state === 'blocked' && m.text), bare = of(rows, (m) => m.state === 'blocked' && !m.text);
  const n = (f) => of(all, f).length, sec = el('section', 'mails'), h = el('h2', '', 'First emails '), parts = [];
  h.append(el('span', '', String(all.length)));
  parts.push(`${n((m) => m.state === 'ready')} ready to send`, `${n((m) => m.state === 'blocked' && m.text)} written with something missing`, `${n((m) => m.state === 'blocked' && !m.text)} waiting for their own two sites`, `${n((m) => m.state === 'sent')} sent`);
  sec.append(h, el('p', '', `${parts.join(', ')}. Each one is put together from the newest script when your Mac sends this list. Nothing goes out without your press on Send, or your tick on the samples page.`), ...ready.map(mailOf), ...written.map(mailOf));
  if (bare.length) { const more = el('details'); more.append(el('summary', '', `${bare.length} waiting for their own two sites`), ...bare.map(mailOf)); sec.append(more); }
  /* What has gone out comes first, newest on top (the owner, 2026-12-30: he couldn't find it under the unsent ones). */
  const gone = el('section', 'mails'), gh = el('h2', '', 'Sent ');
  gh.append(el('span', '', String(n((m) => m.state === 'sent'))));
  gone.append(gh, ...[...sent].sort((a, b) => String(b.mail.at).localeCompare(String(a.mail.at))).map(mailOf));
  $('mails').replaceChildren(...(sent.length ? [gone] : []), sec);
}
/* Only work that waits on nothing but him: a business that answered, an email ready to send, two sites ready to tick. */
function drawHot() {
  const yes = view.rows.filter((r) => r.stage === 'yes'), ready = view.rows.filter((r) => r.mail?.state === 'ready');
  const sites = (view.samples ?? []).filter((b) => !b.on && !b.locked), total = yes.length + ready.length + sites.length;
  $('hotlead').textContent = total ? 'Ready for you right now, closest to money first.' : 'Nothing is ready right now.';
  const part = (title, rows) => {
    if (!rows.length) return [];
    const sec = el('section', 'mails'), h = el('h2', '', `${title} `);
    h.append(el('span', '', String(rows.length))); sec.append(h, ...rows);
    return [sec];
  };
  const line = (name, words, extra) => {
    const d = el('div', 'row rep'), mid = el('div'), acts = el('div', 'acts');
    mid.append(el('strong', '', name), el('p', '', words));
    if (extra) acts.append(extra);
    d.append(mid, acts);
    return d;
  };
  const tick = () => { const b = el('button', 'go', 'Open the sample sites'); b.type = 'button'; b.onclick = () => tab('samples'); return b; };
  $('hot').replaceChildren(
    ...part('Said yes or wrote back', yes.map((r) => line(r.name, [r.city, r.now].filter(Boolean).join('. ')))),
    ...part('Emails ready to send', ready.map(mailOf)),
    ...part('Two sites built, waiting for your tick', sites.map((b) => line(b.name, b.line, tick()))));
}
function draw() {
  const q = $('find').value.trim().toLowerCase(), list = $('list'), s = view.spots, n = (k) => view.rows.filter((r) => r.stage === k).length;
  $('lead').textContent = `${view.rows.length} businesses. ${n('yes')} said yes or wrote back. The ones worth the most to us are on top of each group. A free site with no answer in ${view.days} days comes down by itself.`;
  list.replaceChildren(); drawMails(q);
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
/* Third tab (the owner, 2026-12-29): what Buddy does again and again, last done and next due, and under it the owner's own
   overview of Buddy. Its words come from his Mac with the list; none of them are in this file. */
function copyOf(c) {
  const box = el('div', 'copy'), pre = el('pre'), b = el('button', '', `Copy ${c.label}`);
  pre.textContent = c.text; pre.tabIndex = 0;
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(c.text); b.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren(pre); b.textContent = 'Selected. Press Command C'; }
    setTimeout(() => { b.textContent = `Copy ${c.label}`; }, 2500);
  };
  box.append(b, pre); return box;
}
function drawBuddy() {
  const o = view.buddy;
  $('buddy').replaceChildren(...(o ? o.sections : []).map((s) => {
    const sec = el('section'), h = el('h2', '', `${s.title} `);
    if (s.count) h.append(el('span', '', String(s.count)));
    sec.append(h, ...s.items.map((i) => {
      const d = el('div', 'fact');
      d.append(el('strong', '', i.name));
      if (i.text) d.append(el('p', '', i.text));
      if (i.link && i.link.startsWith('https://')) { const p = el('p'), a = el('a', '', i.link.replace('https://', '')); a.href = i.link; p.append(a); d.append(p); }
      if (i.copy) d.append(copyOf(i.copy));
      if (i.after) d.append(el('p', '', i.after));
      if (i.rule) d.append(el('p', 'rule', i.rule));
      if (i.note) d.append(el('small', '', i.note));
      return d;
    }));
    return sec;
  }));
}
/* Top right (the owner, 2026-12-29): Buddy's soul.md and personality.md, to read and change here. The Mac keeps the files;
   a save carries the version that was open, so a newer one is never written over. */
const FILES = { soul: 'Who Buddy is: his job, the deal with you, how he works.', personality: 'How he sounds when he talks with you.' };
let file = null; // { name, was, text } while one is open
const unsaved = () => !!file && $('filetext').value.trim() !== file.text;
const fileSay = (t, bad) => { $('filesaid').textContent = t; $('filesaid').className = bad ? 'bad' : ''; };
function drawFiles() {
  $('files').hidden = !view.files;
  if (file && view.files && !unsaved() && !busy) { const f = view.files[file.name]; if (f.text !== file.text) $('filetext').value = f.text; file.was = f.print; file.text = f.text; }
  fileButtons();
}
function fileButtons() {
  $('file').hidden = !file;
  for (const n of Object.keys(FILES)) $(`f-${n}`).setAttribute('aria-expanded', String(file?.name === n));
  $('filesave').disabled = busy || !awake || !unsaved();
  $('filetext').readOnly = busy;
}
function openFile(name) {
  if (busy) return;
  if (unsaved()) return fileSay(`${file.name}.md has changes you have not saved. Save them, or press Close twice to drop them.`, true);
  if (file?.name === name) return closeFile();
  const f = view.files[name];
  file = { name, was: f.print, text: f.text };
  $('filename').textContent = `${name}.md`; $('fileabout').textContent = `${FILES[name]} Change anything and press Save.`;
  $('filetext').value = f.text; $('filetext').scrollTop = 0; fileSay(''); fileButtons();
}
function closeFile() { file = null; $('filetext').value = ''; fileSay(''); fileButtons(); }
async function saveFile() {
  if (busy || !unsaved()) return;
  const { name, was } = file, text = $('filetext').value.replace(/\r\n?/g, '\n').trim();
  busy = true; fileButtons(); fileSay('Saving. This takes a few seconds.');
  let words = 'No answer from your Mac yet. Your words are still here. Press Save again in a minute.', bad = true;
  try {
    const { id } = await api({ action: 'tap', key: `file:${name}`, tap: `save:${was}`, text });
    for (let n = 0; n < 40; n++) {
      await wait(3000);
      const j = await api({ action: 'result', id });
      if (!j?.done) continue;
      bad = !j.ok; words = j.ok ? 'Saved. Buddy uses it from his next answer.' : j.error || 'That did not work. Try again.';
      if (j.ok) file.text = text;
      break;
    }
  } catch (e) { words = e.shown ? e.message : 'No internet connection. Your words are still here. Try again.'; }
  busy = false; await load(true).catch(() => {});
  fileSay(words, bad); fileButtons();
}
$('f-soul').onclick = () => openFile('soul'); $('f-personality').onclick = () => openFile('personality');
$('filetext').oninput = fileButtons; $('filesave').onclick = saveFile;
$('fileclose').onclick = () => {
  if (busy) return;
  const b = $('fileclose'); if (!unsaved() || b.classList.contains('sure')) { b.classList.remove('sure'); b.textContent = 'Close'; return closeFile(); }
  b.classList.add('sure'); b.textContent = 'Drop your changes? Press again';
  setTimeout(() => { b.classList.remove('sure'); b.textContent = 'Close'; }, 5000);
};
addEventListener('beforeunload', (e) => { if (unsaved()) e.preventDefault(); });
function drawRepeats() {
  const l = view.repeats, day = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const o = view.buddy, on = o && o.as_of ? `What he does and doesn't do, as of ${day(`${o.as_of}T12:00`)}.` : '';
  $('repeatlead').textContent = !l ? 'Your Mac has not sent this list yet.' : [l.length ? 'Buddy starts each repeat job himself on its day.' : '', on].filter(Boolean).join(' ') || 'Nothing on the list yet.';
  drawBuddy(); drawFiles();
  $('repeats').replaceChildren(...(l ?? []).map((r) => {
    const d = el('div', 'row rep'), mid = el('div'), acts = el('div', 'acts'), t = { key: `repeat:${r.id}`, name: r.title };
    mid.append(el('strong', '', r.title), el('p', '', r.when),
      el('small', '', `${r.last ? `${r.last.ok ? 'Last done' : 'Tried, not finished'} ${day(r.last.at)}` : 'Not done yet'}. ${r.running ? 'Doing it now.' : r.status === 'paused' ? 'Paused.' : r.next ? `Next: ${day(r.next)}.` : ''}`));
    if (r.problem) mid.append(el('small', 'warn', r.problem));
    for (const [act, label] of [...(r.running ? [] : [['run', 'Do it now']]), r.status === 'paused' ? ['resume', 'Resume'] : ['pause', 'Pause']]) {
      const b = el('button', act === 'run' ? 'go' : '', label);
      b.setAttribute('aria-label', `${label}: ${r.title}`); b.disabled = busy || !awake; b.onclick = () => tap(t, act); acts.append(b);
    }
    d.append(mid, acts); return d;
  }));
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
  $('mac').textContent = $('repeatmac').textContent = awake ? 'Up to date.' : `Your Mac is asleep or offline${seen ? ` since ${new Date(seen).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}. The buttons work again when it wakes up.`;
  if (view) fileButtons();
  const same = view && shown === `${j.changed_at} ${awake}` && !redo;
  if (same) return; // nothing new: leave the page as he has it
  shown = `${j.changed_at} ${awake}`; view = j.clients; svc = j.services; boxes();
  if (view) { draw(); drawHot(); drawRepeats(); } else $('lead').textContent = $('repeatlead').textContent = 'Nothing here yet. Your Mac sends the list when it is on.';
  if (svc) drawServices();
}
async function tap(r, action) {
  if (busy) return;
  busy = true; document.querySelectorAll('.acts button, .mail button, .sent input').forEach((b) => { b.disabled = true; });
  const act = action.split(':')[0];
  say(act === 'send' ? `Your Mac checks both links, then sends the email to ${r.name}. This can take a minute.` : action === 'down' || action === 'back' ? 'Your Mac is working on it, this can take a minute.' : 'Sent to your Mac. This takes a few seconds.');
  let words = 'No answer from your Mac yet. Reload the page in a minute to see if it is done.', bad = true;
  try {
    const { id } = await api({ action: 'tap', key: r.key, tap: action });
    for (let n = 0; n < 60; n++) {
      await wait(3000);
      const j = await api({ action: 'result', id });
      if (!j?.done) continue;
      bad = !j.ok; words = j.ok ? `${r.name}: ${{ yes: 'marked as a yes', unyes: 'back where it was', down: 'taken down', back: 'back online', sent: 'ticked', unsent: 'not ticked any more', approve: 'ticked. Its two sites go online now and its email waits for its turn', unapprove: 'not ticked any more. No email goes out, and its links come down', send: `the email went to ${r.mail && r.mail.to}`, run: 'Buddy is on it', pause: 'paused', resume: 'back on' }[act]}.` : j.error || 'That did not work. Try again.';
      break;
    }
  } catch (e) { words = e.shown ? e.message : 'No internet connection. Reload the page and try again.'; }
  busy = false; say(words, bad);
  await load(true).catch(() => { if (view) { draw(); drawHot(); drawRepeats(); } });
  boxes();
}

/* The tick boxes on the samples page. That page is a frame without his sign-in: it says which box he ticked, and the tap
   goes from here. The business comes from his Mac's own list. The fingerprint is the one built into the page he is looking at: his Mac
   refuses it when that is not what it has. */
function boxes(problem = '') {
  const w = $('samples').contentWindow;
  if (w && view?.samples && !$('samples').hidden) w.postMessage({ nb: 'samples', awake, busy, problem, boxes: view.samples.map(({ slug, on, locked, line, print }) => ({ slug, on, locked, line, print })) }, location.origin);
}
addEventListener('message', async (e) => {
  if (e.origin !== location.origin || e.source !== $('samples').contentWindow || !e.data) return;
  if (e.data.nb === 'samples-ready') return boxes();
  const b = e.data.nb === 'samples-tap' && view?.samples?.find((x) => x.slug === e.data.slug);
  if (!b || busy || b.locked) return boxes();
  const print = String(e.data.print);
  if (e.data.on && (!/^[0-9a-f]{16}$/.test(print) || print !== b.print)) return boxes('This page does not show the newest build of these two sites. Reload it, look again, then tick it.');
  const done = tap({ key: b.key, name: b.name }, e.data.on ? `approve:${b.slug}:${print}` : `unapprove:${b.slug}`);
  boxes();
  await done;
  if ($('said').className === 'bad') boxes($('said').textContent); // that line is on the other tab, so the box shows it too
});

/* Second tab: the sample sites, a private project shown at /samples. The server gives a 12-hour cookie first; #samples in
   the address keeps the tab open after a reload. */
async function tab(name) {
  const s = name === 'samples', f = $('samples');
  for (const n of ['clients', 'hottogo', 'samples', 'repeat']) { $(`p-${n}`).hidden = n !== name; $(`t-${n}`).setAttribute('aria-selected', String(n === name)); }
  document.body.classList.toggle('samples', s);
  history.replaceState(null, '', name === 'clients' ? location.pathname : `#${name}`);
  if (!s) return;
  if (f.hidden) $('samplesaid').textContent = 'Opening.';
  try { await api({ action: 'samples' }); if (f.hidden) { f.src = '/samples'; f.hidden = false; } $('samplesaid').textContent = ''; $('samplesaid').hidden = true; }
  catch (e) { $('samplesaid').hidden = false; $('samplesaid').textContent = e.shown ? e.message : 'Can\'t open the samples. Check your internet and try again.'; }
}
$('t-clients').onclick = () => tab('clients'); $('t-samples').onclick = () => tab('samples'); $('t-repeat').onclick = () => tab('repeat'); $('t-hottogo').onclick = () => tab('hottogo');

function door(text) { document.body.classList.remove('samples'); $('inside').hidden = true; $('door').hidden = false; $('google').hidden = false; $('doorsaid').textContent = text; document.title = 'Private page'; }
async function enter() {
  if (!auth.currentUser) return door('Sign in to open it.');
  try { await load(true); $('door').hidden = true; $('inside').hidden = false; document.title = 'Client tracker'; if (['#hottogo', '#samples', '#repeat'].includes(location.hash)) void tab(location.hash.slice(1)); }
  catch (e) { door(e.shown ? (e.code === 'private' ? 'This page is private. Sign in with the Google account that owns it.' : e.message) : 'Can\'t load it. Check your internet and reload the page.'); }
}
$('google').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); $('doorsaid').textContent = 'Opening.'; await enter(); }
  catch (e) { if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e?.code)) $('doorsaid').textContent = e?.code === 'auth/popup-blocked' ? 'Your browser blocked the Google window. Allow pop-ups for this page and try again.' : 'Google sign-in did not work. Try again.'; }
};
$('out').onclick = async () => { await api({ action: 'leave' }).catch(() => {}); await signOut(auth); $('samples').removeAttribute('src'); $('samples').hidden = true; view = svc = null; $('list').replaceChildren(); $('mails').replaceChildren(); $('services').replaceChildren(); $('repeats').replaceChildren(); $('hot').replaceChildren(); $('buddy').replaceChildren(); closeFile(); $('files').hidden = true; $('plans').replaceChildren(); door('Signed out.'); };
$('find').oninput = () => view && draw();
/* Fresh again when he comes back to the tab, and every 5 minutes while he looks (never in the middle of a tap). */
const again = () => { if (!busy && view && !document.hidden && !$('inside').hidden && !document.querySelector('.sure')) load().catch(() => {}); };
document.addEventListener('visibilitychange', again); setInterval(again, 300_000);
const stop = onAuthStateChanged(auth, () => { stop(); void enter(); });
