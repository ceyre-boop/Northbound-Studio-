/* js/checkout-flow.js — checkout.html, the free-website questionnaire.
 *
 * The page is a real form that posts to /api/checkout. This turns it into one
 * question at a time and builds the order itself, as JSON-accepting fetch.
 * No price lives here: the domain price is whatever /api/domain says (cents).
 * Nothing is charged for the website or for automations; only a domain we
 * register for them goes through Stripe.
 */
const EMAIL = 'support@northbound-dev.com';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const money = (cents) => '$' + (cents / 100).toFixed(2);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v; else if (k === 'text') el.textContent = v; else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids) if (kid != null) el.append(kid);
  return el;
}

/* ---------- the questions ---------- */
const NEEDS = {
  inbox: {
    label: 'Answering the same emails, texts and DMs', noun: 'inbox',
    addon: 'Inbox: reads, sorts and drafts replies',
    f: [
      { id: 'where', q: 'Where does it land?', label: 'Where it lands', opts: ['Gmail', 'Outlook', 'Texts', 'Instagram and Facebook DMs', 'A mix'] },
      { id: 'volume', q: 'About how many a day?', label: 'A day', opts: ['Under 10', '10 to 30', '30 to 100', 'More than 100'] },
    ],
  },
  followups: {
    label: 'Chasing follow-ups and quotes', noun: 'follow-up',
    addon: 'Follow-ups: keeps track of leads and quotes and nudges them',
    f: [
      { id: 'where', q: 'Where do your leads and quotes live?', label: 'Where they live', opts: ['Email', 'Texts', 'A spreadsheet', 'A CRM or app', 'Paper or my head'] },
      { id: 'slips', q: 'What slips most?', label: 'What slips', opts: ['New leads wait too long', 'Quotes go quiet', 'Past customers never hear from us', 'All of it'] },
    ],
  },
  scheduling: {
    label: 'Booking, scheduling and reminders', noun: 'scheduling',
    addon: 'Scheduling: books people in and sends reminders',
    f: [
      { id: 'how', q: 'How do people book now?', label: 'How they book', opts: ['Phone calls', 'Texts', 'Email', 'An online tool', 'A mix'] },
      { id: 'hurts', q: 'What hurts most?', label: 'What hurts', opts: ['No-shows', 'Back and forth to find a time', 'Double bookings', 'Sending reminders'] },
    ],
  },
  social: {
    label: 'Posting and keeping up online', noun: 'social posting',
    addon: 'Social: drafts and queues your posts',
    f: [
      { id: 'apps', q: 'Which apps do you keep up?', label: 'Apps', multi: true, opts: ['Instagram', 'Facebook', 'TikTok', 'YouTube', 'LinkedIn', 'Google Business Profile'] },
      { id: 'often', q: 'How often do you manage it?', label: 'How often', opts: ['Every day', 'A few times a week', 'Weekly', 'When I find the time'] },
    ],
  },
  paperwork: {
    label: 'Paperwork, reports and data entry', noun: 'paperwork',
    addon: 'Paperwork: fills in reports and data entry',
    f: [
      { id: 'kind', q: 'What kind of paperwork?', label: 'What kind', opts: ['Invoices and quotes', 'Reports', 'Moving data between apps', 'Forms and records', 'A bit of everything'] },
      { id: 'hours', q: 'About how many hours a week?', label: 'Hours a week', opts: ['Under 2', '2 to 5', '5 to 10', 'More than 10'] },
    ],
  },
  site: { label: 'We just need a real website', noun: '', addon: '', f: [] },
  other: {
    label: 'Something else', noun: '', addon: '',
    f: [{ id: 'words', q: 'Tell us a little about it.', label: 'In their words', text: true }],
  },
};
const NEED_ORDER = ['inbox', 'followups', 'scheduling', 'social', 'paperwork', 'site', 'other'];
const AUTOS = ['inbox', 'followups', 'scheduling', 'social', 'paperwork'];

/* ---------- state ---------- */
const state = {
  need: '', f: { f1: null, f2: null }, otherText: '',
  mode: '', domainText: '', picked: null, // picked: {domain, cents}
  addonChoice: '', // '' unanswered, 'none', or an addon string
};
const form = $('#order');
let steps = [];
let cur = '';
let sending = false;

function stepIds() {
  const ids = ['need'];
  if (state.need && state.need !== 'site') { ids.push('f1'); if (state.need !== 'other') ids.push('f2'); }
  ids.push('domain', 'addon', 'contact', 'review');
  return ids;
}
const val = (id) => $('#' + id).value.trim();
const el = (id) => $('#s-' + id);

/* ---------- option cards ---------- */
function opt({ name, value, label, desc, multi, n, checked, onChange, extra, disabled, cls }) {
  const input = h('input', { type: multi ? 'checkbox' : 'radio', name, value, checked: !!checked, disabled: !!disabled, 'data-num': n ? String(n) : false });
  const txt = h('span', { class: 'txt' }, h('span', { text: label }));
  if (desc) txt.append(h('small', { text: desc }));
  const card = h('span', { class: 'card' }, n ? h('span', { class: 'num', 'aria-hidden': 'true', text: String(n) }) : null, txt);
  if (extra) card.append(...extra);
  const lab = h('label', { class: 'opt' + (cls ? ' ' + cls : '') }, input, card);
  lab.style.setProperty('--i', String((n || 1) - 1));
  input.addEventListener('change', () => onChange(input));
  return lab;
}

function renderNeed() {
  const box = $('#need-opts');
  NEED_ORDER.forEach((k, i) => box.append(opt({
    name: 'need', value: k, label: NEEDS[k].label, n: i + 1, checked: state.need === k,
    onChange: () => setNeed(k),
  })));
}

function setNeed(k) {
  if (state.need !== k) { state.f = { f1: null, f2: null }; state.otherText = ''; state.addonChoice = ''; }
  state.need = k;
  renderFollowups();
  renderAddon();
  sheet();
  clearMsg();
}

function renderFollowups() {
  const defs = NEEDS[state.need] ? NEEDS[state.need].f : [];
  ['f1', 'f2'].forEach((slot, i) => {
    const def = defs[i];
    const body = $('#' + slot + '-body');
    body.replaceChildren();
    if (!def) return;
    $('#q-' + slot).textContent = def.q;
    if (def.text) {
      const ta = h('textarea', { id: 'f-other', rows: '4', maxlength: '300', 'aria-labelledby': 'q-' + slot, placeholder: 'A sentence or two is plenty' });
      ta.value = state.otherText;
      ta.addEventListener('input', () => { state.otherText = ta.value; sheet(); });
      body.append(h('div', { class: 'field' }, ta));
      return;
    }
    const box = h('div', { class: 'opts' + (def.multi ? ' multi' : ''), role: def.multi ? 'group' : 'radiogroup', 'aria-labelledby': 'q-' + slot });
    def.opts.forEach((o, j) => {
      const sel = state.f[slot];
      box.append(opt({
        name: slot, value: o, label: o, n: j + 1, multi: def.multi,
        checked: def.multi ? Array.isArray(sel) && sel.includes(o) : sel === o,
        onChange: () => {
          if (def.multi) state.f[slot] = $$('input:checked', box).map((x) => x.value);
          else state.f[slot] = o;
          sheet();
        },
      }));
    });
    body.append(box);
  });
}

function renderMode() {
  const box = $('#mode-opts');
  [['have', 'Yes, I have one', 'Nothing to pay.'], ['need', "No, I'll need one", 'We register it for you, at cost.']].forEach(([v, label, desc], i) => {
    box.append(opt({
      name: 'mode', value: v, label, desc, n: i + 1, checked: state.mode === v,
      onChange: () => { state.mode = v; showMode(); sheet(); clearMsg(); },
    }));
  });
}

function showMode() {
  $('#panel-own').hidden = state.mode !== 'have';
  $('#panel-need').hidden = state.mode !== 'need';
}

function renderAddon() {
  const box = $('#addon-opts');
  box.replaceChildren();
  const k = state.need;
  const pick = (value) => () => { state.addonChoice = value; sheet(); clearMsg(); };
  if (AUTOS.includes(k)) {
    $('#addon-q').textContent = `Want us to quote the ${NEEDS[k].noun} automation too?`;
    box.append(
      opt({ name: 'addon', value: NEEDS[k].addon, label: 'Yes, quote it', desc: NEEDS[k].addon, n: 1, checked: state.addonChoice === NEEDS[k].addon, onChange: pick(NEEDS[k].addon) }),
      opt({ name: 'addon', value: 'none', label: 'Just the website for now', n: 2, checked: state.addonChoice === 'none', onChange: pick('none') }),
    );
  } else {
    $('#addon-q').textContent = 'Want us to quote an automation too?';
    AUTOS.forEach((a, i) => box.append(opt({ name: 'addon', value: NEEDS[a].addon, label: NEEDS[a].addon.split(':')[0], desc: NEEDS[a].addon.split(': ')[1], n: i + 1, checked: state.addonChoice === NEEDS[a].addon, onChange: pick(NEEDS[a].addon) })));
    box.append(opt({ name: 'addon', value: 'none', label: 'Not now, just the website', n: AUTOS.length + 1, checked: state.addonChoice === 'none', onChange: pick('none') }));
  }
}

/* ---------- the domain search ---------- */
let timer = 0;
let seq = 0;
let ctl = null;
const domStatus = $('#dom-status');
const domBox = $('#dom-results');

function say(text, warn) { domStatus.textContent = text; domStatus.classList.toggle('warn', !!warn); }

function search() {
  const q = $('#dom-q').value.trim();
  clearTimeout(timer);
  if (ctl) ctl.abort();
  state.picked = null; sheet();
  domBox.replaceChildren();
  if (q.length < 2) { domBox.removeAttribute('aria-busy'); say(''); return; }
  say('Looking for names...');
  domBox.setAttribute('aria-busy', 'true');
  timer = setTimeout(() => run(q), 450);
}

async function run(q) {
  const mine = ++seq;
  ctl = new AbortController();
  try {
    const res = await fetch('/api/domain', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ q }), signal: ctl.signal });
    const data = await res.json().catch(() => ({}));
    if (mine !== seq) return;
    domBox.removeAttribute('aria-busy');
    if (res.status === 429) { say(data.error || "That's a lot of searches in a short time. Give it a few minutes, then try again.", true); return; }
    if (!res.ok || !data.ok) { say(data.error || 'Please type a name for your website, like your business name.', true); return; }
    drawResults(data);
  } catch (err) {
    if (mine !== seq || (err && err.name === 'AbortError')) return;
    domBox.removeAttribute('aria-busy');
    say(`We couldn't reach the name search just now. Try again in a moment, or email ${EMAIL}.`, true);
  }
}

function drawResults(data) {
  domBox.replaceChildren();
  const list = data.results || [];
  const free = list.filter((r) => r.available === true).length;
  list.forEach((r, i) => {
    const can = r.available === true;
    const status = r.available === true ? 'Available' : r.available === false ? 'Taken' : "Couldn't check just now";
    domBox.append(opt({
      name: 'dom', value: r.domain, label: r.domain, disabled: !can, cls: r.available === false ? 'off' : r.available === null ? 'off unk' : '',
      desc: can ? `Registered for you for 1 year, at cost` : '', n: 0,
      extra: [h('span', { class: can ? 'price' : 'tick', text: can ? money(r.cents) : status })],
      onChange: () => { state.picked = { domain: r.domain, cents: r.cents }; sheet(); clearMsg(); },
    }));
    const lab = domBox.lastChild;
    $('.txt', lab).append(h('span', { class: 'sr-only', text: '. ' + status }));
    lab.style.setProperty('--i', String(i));
  });
  const note = data.note ? data.note + ' ' : '';
  say(note + (free ? `${free} of ${list.length} names are available.` : 'None of these are available. Try a different name.'), !free);
}

/* ---------- the "Your build" sheet ---------- */
function bottleneckText() {
  if (!state.need) return '';
  if (state.need === 'other') return state.otherText.trim() || NEEDS.other.label;
  return NEEDS[state.need].label;
}
function domainLine() {
  if (state.mode === 'have') return { text: domainOwned() || 'Yours already, nothing to pay', pending: false };
  if (state.mode === 'need' && state.picked) return { text: `${state.picked.domain}, 1 year, ${money(state.picked.cents)}`, pending: false };
  return { text: 'Pending', pending: true };
}
const lines = {};
function sheet() {
  const dom = domainLine();
  const rows = [
    ['site', 'Website', 'Free. Hosting free, no monthly fee.', false],
    ['domain', 'Domain', dom.text, dom.pending],
  ];
  if (state.need) rows.push(['need', 'Eating your week', bottleneckText(), false]);
  if (state.addonChoice) rows.push(['addon', 'Automation', state.addonChoice === 'none' ? 'None for now' : `To quote: ${state.addonChoice}`, false]);
  const list = $('#sheet-list');
  let last = '';
  for (const [key, label, text, pending] of rows) {
    let row = lines[key];
    if (!row) {
      row = lines[key] = { root: h('div', {}, h('dt', { text: label }), h('dd')), text: null };
      list.append(row.root);
    }
    row.root.classList.toggle('pending', pending);
    const dd = $('dd', row.root);
    if (row.text !== text) {
      dd.textContent = text;
      if (row.text !== null) { row.root.classList.remove('fresh'); void row.root.offsetWidth; row.root.classList.add('fresh'); }
      row.text = text;
      if (key !== 'site') last = `${label}: ${text}`;
    }
  }
  for (const k of Object.keys(lines)) if (!rows.some((r) => r[0] === k)) { lines[k].root.remove(); delete lines[k]; }
  if (last) $('#sheet-peek').textContent = last;
  else if (!$('#sheet-peek').textContent) $('#sheet-peek').textContent = 'Website: free';
}

/* ---------- reading the answers ---------- */
function domainOwned() {
  let s = val('domain').toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '');
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(s) && /\.[a-z]{2,24}$/.test(s) ? s : '';
}
function answersText() {
  if (!state.need) return '';
  const n = NEEDS[state.need];
  const out = [`What's eating their week: ${n.label}`];
  n.f.forEach((d, i) => {
    const v = d.text ? state.otherText.trim() : state.f['f' + (i + 1)];
    const t = Array.isArray(v) ? v.join(', ') : v;
    if (t) out.push(`${d.label}: ${t}`);
  });
  // Which page sent them (checkout.html?from=ai), so an order shows where it came from.
  const from = new URLSearchParams(location.search).get('from');
  if (/^[a-z0-9-]{1,24}$/.test(from || '')) out.splice(1, 0, `Came from: /${from}`);
  return out.join('\n').slice(0, 1200);
}
function domainValue() { return state.mode === 'have' ? domainOwned() : state.picked ? state.picked.domain : ''; }
function addonValue() { return state.addonChoice && state.addonChoice !== 'none' ? state.addonChoice : ''; }
function payLabel() { return state.mode === 'need' && state.picked ? `Pay ${money(state.picked.cents)} for the domain` : 'Send my order'; }

/* ---------- moving between questions ---------- */
function clearMsg() { $('#msg').replaceChildren(); $$('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid')); }
function say2(text, node) { const m = $('#msg'); m.replaceChildren(text); if (node) m.append(node); }

function validate(id) {
  if (id === 'need') return state.need ? '' : 'Pick the one that fits best.';
  if (id === 'f2' || id === 'f1') {
    if (state.need === 'other' && !state.otherText.trim()) { return ['A few words is enough.', '#f-other']; }
    return '';
  }
  if (id === 'domain') {
    if (!state.mode) return 'Do you already have a domain?';
    if (state.mode === 'have') return domainOwned() ? '' : ['Please type the domain you own, like yourbusiness.com.', '#domain'];
    return state.picked ? '' : ['Pick one of the available names.', '#dom-q'];
  }
  if (id === 'addon') return state.addonChoice ? '' : 'Choose one. "Just the website" is a fine answer.';
  if (id === 'contact') {
    if (!val('f-name')) return ['Please tell us your name.', '#f-name'];
    if (!val('f-business')) return ['Please tell us your business name.', '#f-business'];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val('f-email'))) return ['Please check your email address.', '#f-email'];
    if (val('f-phone').replace(/\D/g, '').length < 7) return ['Please leave a phone number we can call.', '#f-phone'];
  }
  return '';
}

function show(id, dir, focus) {
  steps = stepIds();
  if (!steps.includes(id)) id = steps[0];
  cur = id;
  $$('.step').forEach((s) => s.classList.remove('cur', 'in-fwd', 'in-back'));
  const s = el(id);
  s.classList.add('cur');
  if (dir) { void s.offsetWidth; s.classList.add(dir > 0 ? 'in-fwd' : 'in-back'); }
  const i = steps.indexOf(id);
  $('#bar').style.transform = `scaleX(${(i + 1) / steps.length})`;
  $('#kicker').textContent = `${i + 1} of ${steps.length}`;
  $('#back').hidden = false;
  $('#back').textContent = i === 0 ? '← Home' : 'Back';
  const next = $('#next');
  next.textContent = id === 'review' ? payLabel() : id === 'contact' ? 'Review my order' : 'Continue';
  if (id === 'review') buildReview();
  if (id === 'domain') showMode();
  clearMsg();
  if (focus) { const q = $('.q', s); q.focus(); }
}

function go(id, dir, push = true) {
  show(id, dir, true);
  if (push) history.pushState({ id }, '', location.href);
}

function next() {
  if (sending) return;
  const bad = validate(cur);
  if (bad) {
    const [text, target] = Array.isArray(bad) ? bad : [bad, null];
    say2(text);
    const t = target && $(target);
    if (t) { t.setAttribute('aria-invalid', 'true'); t.focus(); }
    return;
  }
  if (cur === 'review') { submit(); return; }
  steps = stepIds();
  go(steps[steps.indexOf(cur) + 1], 1);
}

function back() {
  steps = stepIds();
  const i = steps.indexOf(cur);
  if (i <= 0) { location.href = '/'; return; }
  go(steps[i - 1], -1);
}

function buildReview() {
  const dl = $('#review-list');
  dl.replaceChildren();
  const rows = [
    ['Website', 'Free. Hosting is free too, and there is no monthly fee.'],
    ['Domain', state.mode === 'have' ? `${domainOwned()}, yours already. Nothing to pay.` : state.picked ? `${state.picked.domain}, registered for you for 1 year, ${money(state.picked.cents)}` : ''],
    ['Automation', addonValue() ? `${addonValue()}. Quoted separately, not charged.` : 'None for now'],
    ['Eating your week', bottleneckText()],
    ['You', `${val('f-name')}, ${val('f-business')}`],
    ['Email', val('f-email')],
    ['Phone', val('f-phone')],
  ];
  for (const [k, v] of rows) dl.append(h('div', {}, h('dt', { text: k }), h('dd', { text: v })));
  $('#pay-note').textContent = state.mode === 'need' && state.picked
    ? `You pay ${money(state.picked.cents)} to register ${state.picked.domain} for one year, on Stripe's page. That is the only charge. No card details are entered on this site. We'll be in touch by email.`
    : "Nothing is charged. We'll be in touch by email.";
}

/* ---------- sending ---------- */
async function submit() {
  sending = true;
  const btn = $('#next');
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'One moment...';
  clearMsg();
  const body = new URLSearchParams({
    buy: 'free-site', spec: $('#spec').value, domain: domainValue(), has_domain: state.mode === 'have' ? '1' : '',
    answers: answersText(), addon: addonValue(),
    name: val('f-name'), business: val('f-business'), email: val('f-email'), phone: val('f-phone'), nb_hp_7: $('#f-hp7').value,
  });
  try {
    const res = await fetch('/api/checkout', { method: 'POST', headers: { Accept: 'application/json' }, body });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok) {
      location.href = data.url || 'order-received.html';
      return;
    }
    const text = (data && data.error) || 'Something went wrong on our side.';
    const mail = h('a', { href: 'mailto:' + EMAIL, text: EMAIL });
    say2(text + ' Or email ', mail);
    $('#msg').append('.');
    if (res.status === 409 || /taken/i.test(text)) {
      const b = h('button', { type: 'button', text: 'Pick another domain' });
      b.addEventListener('click', () => { state.picked = null; state.mode = 'need'; $$('#mode-opts input').forEach((x) => { x.checked = x.value === 'need'; }); $$('#dom-results input').forEach((x) => { x.checked = false; }); sheet(); go('domain', -1); search(); });
      $('#msg').append(b);
    }
  } catch {
    say2(`We couldn't reach our server. Your answers are still here. Try again, or email `, h('a', { href: 'mailto:' + EMAIL, text: EMAIL }));
    $('#msg').append('.');
  }
  sending = false;
  btn.disabled = false; btn.textContent = label;
}

/* ---------- wiring ---------- */
async function readSpec() {
  const p = new URLSearchParams(location.search);
  const raw = p.get('s') || p.get('spec');
  if (!raw) return;
  try {
    const m = await import('./spec.js');
    const a = m.decode(raw);
    if (a) $('#spec').value = m.encode(a);
  } catch { /* the order does not need it */ }
}

function boot() {
  /* The plain-form fallbacks are not part of the questionnaire; drop them so
     headings and fields exist once. */
  $$('.nojs').forEach((n) => n.parentNode.removeChild(n));
  renderNeed(); renderMode(); renderAddon();
  $('#domain').addEventListener('input', () => { sheet(); });
  $('#dom-q').addEventListener('input', search);
  $('#dom-q').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { const f = $('#dom-results input:not([disabled])'); if (f) { e.preventDefault(); f.focus(); } }
  });
  $('#back').addEventListener('click', back);
  $('#next').addEventListener('click', next);
  form.addEventListener('submit', (e) => { e.preventDefault(); next(); });
  $('#sheet-toggle').addEventListener('click', () => {
    const open = $('#sheet').classList.toggle('open');
    $('#sheet-toggle').setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    const tag = t.tagName;
    const typing = tag === 'TEXTAREA' || (tag === 'INPUT' && !['radio', 'checkbox'].includes(t.type));
    if (e.key === 'Enter') {
      if (tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault(); next(); return;
    }
    if (typing || !/^[1-9]$/.test(e.key)) return;
    const input = $$('.step.cur input[data-num]:not([disabled])').find((x) => x.dataset.num === e.key);
    if (input) { e.preventDefault(); input.click(); input.focus({ preventScroll: true }); }
  });
  window.addEventListener('popstate', (e) => { if (!sending) show((e.state && e.state.id) || steps[0], -1, true); });
  // Back from Stripe's page restores this one from the cache, mid-send: redraw the step so the button reads right again.
  window.addEventListener('pageshow', (e) => { if (e.persisted) { sending = false; $('#next').disabled = false; show(cur, 0, false); } });

  const need = new URLSearchParams(location.search).get('need');
  let start = 'need';
  if (need && Object.prototype.hasOwnProperty.call(NEEDS, need)) {
    $$('#need-opts input').forEach((x) => { x.checked = x.value === need; });
    setNeed(need);
    start = stepIds()[1];
  }
  sheet();
  show(start, 0, false);
  history.replaceState({ id: start }, '', location.href);
  readSpec();
}

/* Module scripts run before DOMContentLoaded, where checkout.html's head
   script looks for "flow-on"; without it the plain form shows. */
try { boot(); document.documentElement.classList.add('flow-on'); } catch (err) { document.documentElement.classList.remove('js'); console.warn('checkout-flow failed; showing the plain form', err); }
