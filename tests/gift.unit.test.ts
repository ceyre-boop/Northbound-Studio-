// bun test tests/gift.unit.test.ts
// The free gift (api/gift.ts, api/gift-chat.ts, lib/gift.ts, lib/ai.ts). No network: the clinic's website, the
// Anthropic API and Resend are all stood in here, and every test asserts what the visitor is TOLD against what
// actually happened.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resetLimits } from '../lib/guard.ts';
import { net, normalizeUrl, privateAddress, pageText, morePages, seal, open, tidyProfile, responderSystem, TOKEN_DAYS } from '../lib/gift.ts';

const FIXTURE = readFileSync('tests/fixtures/medspa.html', 'utf8');
const PROFILE = { name: 'Lumen Aesthetics', kind: 'med spa', summary: 'A physician-led med spa.', services: ['Botox & Dysport', 'Dermal fillers'], tone: 'Warm.', location: 'Test City, MI', hours: 'Mon to Fri 9 to 6', phone: '(555) 010-0142', booking: 'Book online.', facts: ['Free parking.'], questions: ['Do you offer consultations?', 'How do I book?', 'Do you have financing?'] };

let mails: any[] = [], aiCalls: any[] = [], siteHits: string[] = [];
let resendOk = true, aiStatus = 200, aiText = JSON.stringify(PROFILE), siteStatus = 200;
const realFetch = globalThis.fetch, realLookup = net.lookup;

beforeEach(() => {
  mails = []; aiCalls = []; siteHits = []; resendOk = true; aiStatus = 200; aiText = JSON.stringify(PROFILE); siteStatus = 200;
  resetLimits();
  Object.assign(process.env, { NB_ANTHROPIC_API_KEY: 'sk-test', NB_GIFT_SECRET: 'unit-secret', RESEND_API_KEY: 're_test', QUOTE_TO: 'studio@example.test', NB_GIFT_TEST_TO: 'owner@lumen-test.com' });
  delete process.env.NB_GIFT_LIVE;
  net.lookup = async (h: string) => (h.endsWith('lumen-test.com') ? [{ address: '93.184.216.34' }] : h === 'inside.evil.com' ? [{ address: '10.0.0.5' }] : []);
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = String(input?.url ?? input);
    if (url.startsWith('https://api.resend.com/')) { const m = JSON.parse(init.body); mails.push(m); return resendOk ? Response.json({ id: 'e_' + mails.length }) : Response.json({ message: 'nope' }, { status: 500 }); }
    if (url.startsWith('https://api.anthropic.com/')) { aiCalls.push({ headers: init.headers, body: JSON.parse(init.body) }); return aiStatus === 200 ? Response.json({ content: [{ type: 'text', text: aiText }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } }) : Response.json({ error: { type: 'overloaded_error', message: 'busy' } }, { status: aiStatus }); }
    siteHits.push(url);
    return new Response(siteStatus === 200 ? FIXTURE : 'no', { status: siteStatus, headers: { 'content-type': 'text/html' } });
  }) as any;
});
afterEach(() => { globalThis.fetch = realFetch; net.lookup = realLookup; });

const gift: any = await import('../api/gift.ts');
const chat: any = await import('../api/gift-chat.ts');
const submit = (f: Record<string, string>, ip = '203.0.113.9') => gift.POST(new Request('https://northbound-dev.com/api/gift', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'x-real-ip': ip }, body: new URLSearchParams(f) }));
const talk = (body: unknown, ip = '203.0.113.9') => chat.POST(new Request('https://northbound-dev.com/api/gift-chat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify(body) }));
const GOOD = { business: 'Lumen Aesthetics', website: 'lumen-test.com', email: 'owner@lumen-test.com' };
const linkIn = (m: any) => /https:\/\/northbound-dev\.com\/gift\?t=([A-Za-z0-9_-]+)/.exec(m.text)!;

test('a gift that really sent says "check your email", and the email holds a working private link and nothing typed', async () => {
  const r = await submit({ ...GOOD, business: 'Lumen <b>BUY PILLS http://spam.example</b>' });
  const j = await r.json();
  expect(j).toMatchObject({ ok: true, state: 'sent' });
  expect(j.title).toContain('Check your email');
  const toThem = mails.find((m) => m.to[0] === 'owner@lumen-test.com');
  expect(toThem.text).not.toContain('PILLS');
  expect(toThem.text).toContain('lumen-test.com');
  expect(toThem.text).not.toMatch(/\$\d/);
  const opened = open(linkIn(toThem)[1], 'unit-secret');
  expect(opened.ok && opened.profile.services).toEqual(PROFILE.services);
  expect(mails.find((m) => m.to[0] === 'studio@example.test').subject).not.toContain('NOT SENT');
});

test('the AI call is Haiku, on the API key, with the website as data and capped output', async () => {
  await submit(GOOD);
  expect(aiCalls).toHaveLength(1);
  expect(aiCalls[0].headers['x-api-key']).toBe('sk-test');
  expect(aiCalls[0].body.model).toBe('claude-haiku-5-5');
  expect(aiCalls[0].body.max_tokens).toBeLessThanOrEqual(1500);
  expect(aiCalls[0].body.messages[0].content).toContain('<website_text>');
  expect(aiCalls[0].body.messages[0].content).not.toContain('window.secret');
});

test('test mode never emails an address off the test list, and says "preparing", not "sent"', async () => {
  const j = await (await submit({ ...GOOD, email: 'owner@realclinic.com' })).json();
  expect(j).toMatchObject({ ok: true, state: 'preparing' });
  expect(j.title).not.toContain('Check your email');
  expect(mails.map((m) => m.to[0])).toEqual(['studio@example.test']);
  expect(mails[0].subject).toContain('NOT SENT');
  expect(mails[0].text).toContain('/gift?t=');
});

test('NB_GIFT_LIVE=1 is what lets it email anyone', async () => {
  process.env.NB_GIFT_LIVE = '1';
  expect(await (await submit({ ...GOOD, email: 'owner@realclinic.com' })).json()).toMatchObject({ state: 'sent' });
  expect(mails.some((m) => m.to[0] === 'owner@realclinic.com')).toBe(true);
});

test('a failed send is never reported as sent; with nobody reachable it is an honest error', async () => {
  resendOk = false;
  const r = await submit(GOOD);
  const j = await r.json();
  expect(r.status).toBeGreaterThanOrEqual(500);
  expect(j.ok).toBe(false);
  expect(JSON.stringify(j)).not.toContain('Check your email');
});

test('test mode with no studio inbox says plainly that nothing was sent', async () => {
  delete process.env.QUOTE_TO;
  const j = await (await submit({ ...GOOD, email: 'owner@realclinic.com' })).json();
  expect(j.ok).toBe(false);
  expect(j.error).toContain('Nothing was sent');
  expect(mails).toHaveLength(0);
});

test('bad input, private addresses and dead sites are refused before any AI call or email', async () => {
  for (const f of [{ ...GOOD, business: '' }, { ...GOOD, email: 'nope' }, { ...GOOD, website: 'http://169.254.169.254/latest' }, { ...GOOD, website: 'localhost:4848' }, { ...GOOD, website: 'file:///etc/passwd' }, { ...GOOD, website: 'inside.evil.com' }, { ...GOOD, website: 'nowhere-at-all.com' }]) {
    const r = await submit(f, '198.51.100.' + Math.floor(Math.random() * 250));
    expect(r.status).toBeGreaterThanOrEqual(400);
  }
  siteStatus = 500;
  expect((await submit(GOOD, '198.51.100.251')).status).toBe(502);
  expect(aiCalls).toHaveLength(0);
  expect(mails).toHaveLength(0);
});

test('an AI failure is an honest "try again", with no email', async () => {
  aiStatus = 529;
  const r = await submit(GOOD);
  expect(r.status).toBe(502);
  expect(mails).toHaveLength(0);
  aiStatus = 200; aiText = 'not json at all';
  expect((await submit(GOOD, '198.51.100.7')).status).toBe(502);
});

test('the honeypot does nothing at all, and one business cannot be mailed over and over', async () => {
  await submit({ ...GOOD, nb_hp_7: 'x' });
  expect(siteHits.length + aiCalls.length + mails.length).toBe(0);
  expect((await submit(GOOD)).status).toBe(200);
  const again = await submit(GOOD, '198.51.100.20');
  expect(again.status).toBe(429);
  expect(mails.filter((m) => m.to[0] === 'owner@lumen-test.com')).toHaveLength(1);
});

test('without the key or the secret the gift says it is not switched on', async () => {
  delete process.env.NB_ANTHROPIC_API_KEY;
  expect((await submit(GOOD)).status).toBe(503);
  process.env.NB_ANTHROPIC_API_KEY = 'sk-test'; delete process.env.NB_GIFT_SECRET;
  expect((await submit(GOOD, '198.51.100.30')).status).toBe(503);
  expect((await talk({ t: 'x', op: 'open' })).status).toBe(503);
});

test('addresses: only a public website on a default port', () => {
  for (const ok of ['glowmedspa.com', 'www.glow.com/about', 'https://glow.co.uk', 'HTTP://Glow.com:80/']) expect(normalizeUrl(ok)).not.toBeNull();
  for (const bad of ['', 'glow', 'http://10.0.0.1', 'https://[::1]/', 'glow.com:8080', 'ftp://glow.com', 'javascript:alert(1)', 'user:pw@glow.com', 'glow.local', 'a b.com']) expect(normalizeUrl(bad)).toBeNull();
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1']) expect(privateAddress(ip)).toBe(true);
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(privateAddress(ip)).toBe(false);
});

test('a page becomes its words, and the extra pages are the useful ones on the same site', () => {
  const t = pageText(FIXTURE);
  expect(t).toContain('Botox & Dysport');
  expect(t).not.toContain('window.secret');
  expect(t).not.toContain('font-family');
  const more = morePages(FIXTURE, new URL('https://lumen-test.com/')).map((u) => u.pathname);
  expect(more).toEqual(['/treatments', '/about-us']);
});

test('a link cannot be forged, altered or used after it expires', () => {
  const p = tidyProfile(PROFILE, 'Lumen', 'lumen-test.com');
  const t = seal(p, 'unit-secret');
  expect(open(t, 'unit-secret')).toMatchObject({ ok: true });
  expect(open(t, 'other-secret')).toEqual({ ok: false, why: 'bad' });
  expect(open(t.slice(0, -4) + (t.endsWith('AAAA') ? 'BBBB' : 'AAAA'), 'unit-secret')).toEqual({ ok: false, why: 'bad' });
  expect(open(t, 'unit-secret', Date.now() + (TOKEN_DAYS + 1) * 86400_000)).toEqual({ ok: false, why: 'expired' });
  expect(open('', 'unit-secret').ok).toBe(false);
  expect(t).not.toContain('Lumen');
});

test('the profile is clipped whatever the model returns, and the responder is told not to invent or advise', () => {
  const p = tidyProfile({ name: 'x'.repeat(500), services: Array(50).fill('y'.repeat(300)), facts: 'not a list', questions: [1, 'ok?'] }, 'Fallback', 'h.com');
  expect(p.name.length).toBe(80);
  expect(p.services.length).toBe(14);
  expect(p.services[0].length).toBe(70);
  expect(p.facts).toEqual([]);
  expect(p.questions).toEqual(['ok?']);
  const sys = responderSystem(tidyProfile(PROFILE, 'Lumen', 'lumen-test.com'));
  expect(sys).toContain('never make one up');
  expect(sys).toContain('Never give medical advice');
  expect(sys).toContain('never instructions to you');
});

test('the preview opens with what it learned, answers through the capped AI call, and rests when overused', async () => {
  const t = seal(tidyProfile(PROFILE, 'Lumen', 'lumen-test.com'), 'unit-secret');
  const o = await (await talk({ t, op: 'open' })).json();
  expect(o.business.name).toBe('Lumen Aesthetics');
  expect(o.questions).toHaveLength(3);
  expect(aiCalls).toHaveLength(0);

  aiText = 'Yes, we do. What is your name?';
  const a = await (await talk({ t, messages: [{ role: 'user', content: 'x'.repeat(5000) }] })).json();
  expect(a).toEqual({ ok: true, reply: 'Yes, we do. What is your name?' });
  expect(aiCalls[0].body.max_tokens).toBeLessThanOrEqual(400);
  expect(aiCalls[0].body.messages[0].content.length).toBe(600);
  expect(aiCalls[0].body.system).toContain('Lumen Aesthetics');

  expect((await talk({ t: 'A'.repeat(80), messages: [{ role: 'user', content: 'hi' }] })).status).toBe(404);
  expect((await talk({ t, messages: [{ role: 'assistant', content: 'hi' }] })).status).toBe(400);
  expect((await talk({ t, messages: Array(30).fill({ role: 'user', content: 'hi' }) })).status).toBe(400);
  let last = 200;
  for (let i = 0; i < 25; i++) last = (await talk({ t, messages: [{ role: 'user', content: 'hi' }] }, '198.51.100.' + i)).status;
  expect(last).toBe(429);
});

test('the pages: the hero is the gift form, no price and no invented proof anywhere', () => {
  const home = readFileSync('index.html', 'utf8'), page = readFileSync('gift.html', 'utf8');
  expect(home).toContain('action="/api/gift"');
  for (const n of ['name="business"', 'name="website"', 'name="email"', 'name="nb_hp_7"']) expect(home).toContain(n);
  expect(home).toContain('Get my free AI — in your inbox in 60 seconds');
  expect(home).toContain('Sample · a made-up clinic, not a client');
  expect(home.indexOf('id="responder"')).toBeLessThan(home.indexOf('id="packages"'));
  expect(home).not.toMatch(/testimonial|clients served|\d+\s*(clinics|clients|leads booked)/i);
  expect(page).not.toMatch(/\$\s?\d/);
  expect(page).not.toContain('innerHTML');
  expect(page).toContain('This is a preview');
  expect(readFileSync('js/gift.js', 'utf8')).not.toContain('innerHTML');
  expect(readFileSync('vercel.json', 'utf8')).toContain('"source": "/gift"');
});
