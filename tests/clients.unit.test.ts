/* tests/clients.unit.test.ts — the owner's locked page (/clients, api/clients.ts): who is let in, and what a tap may say.
 * A pretend Google signs with a certificate made for this run; the database is pretend too. */
import { afterAll, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createHmac, createSign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GET, POST } from '../api/clients.ts';
import { CERTS_URL, forgetCerts } from '../lib/account.ts';
import { resetLimits } from '../lib/guard.ts';

type Obj = Record<string, any>;
const pair = () => {
  const d = mkdtempSync(join(tmpdir(), 'nb-cert-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(d, 'k'), '-out', join(d, 'c'), '-days', '2', '-subj', '/CN=test'], { stdio: 'ignore' });
    return { pem: readFileSync(join(d, 'k'), 'utf8'), cert: readFileSync(join(d, 'c'), 'utf8') };
  } finally { rmSync(d, { recursive: true }); }
};
let google: { pem: string; cert: string }, stranger: { pem: string; cert: string }, asked: Obj[] = [], db = 200;
const realFetch = globalThis.fetch, quiet = spyOn(console, 'error').mockImplementation(() => {});
beforeAll(() => {
  google = pair(); stranger = pair();
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    if (url === CERTS_URL) return Response.json({ k1: google.cert });
    expect(url).toBe('https://kvnvopieewlozpzriggu.supabase.co/rest/v1/rpc/nb_tracker');
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ clients: { rows: [] } }, { status: db });
  }) as typeof fetch;
});
afterAll(() => { globalThis.fetch = realFetch; quiet.mockRestore(); delete process.env.NB_OWNER_EMAILS; delete process.env.NB_TRACKER_KEY; });
beforeEach(() => { resetLimits(); forgetCerts(); asked = []; db = 200; Object.assign(process.env, { NB_OWNER_EMAILS: 'Owner@example.com, second@example.com', NB_TRACKER_KEY: 'k-test' }); });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(over: Obj = {}, pem = google.pem) {
  const s = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://securetoken.google.com/northbound-c659f', aud: 'northbound-c659f', sub: 'uidOwner01', auth_time: s - 30, iat: s - 30, exp: s + 3600, email: 'owner@example.com', email_verified: true, firebase: { sign_in_provider: 'google.com' }, ...over })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(pem).toString('base64url')}`;
}
const post = (b: unknown) => POST(new Request('https://x/api/clients', { method: 'POST', body: JSON.stringify(b) }));

test('the owner, signed in with Google, gets the list, never cached', async () => {
  const r = await post({ token: token(), action: 'list' });
  expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('no-store');
  expect(asked).toEqual([{ k: 'k-test', op: 'read', arg: {} }]);
});
test('nobody else gets in, and the database is never asked', async () => {
  const s = Math.floor(Date.now() / 1000);
  const out: [string, unknown, number][] = [
    ['a stranger', token({ email: 'pat@example.com' }), 403],
    ['a password account made with the owner\'s email', token({ firebase: { sign_in_provider: 'password' } }), 403],
    ['the owner\'s email, not confirmed', token({ email_verified: false }), 403],
    ['no word on how they signed in', token({ firebase: undefined }), 403],
    ['an email that only contains the owner\'s', token({ email: 'owner@example.com.evil.com' }), 403],
    ['signed by someone else', token({}, stranger.pem), 401],
    ['another project', token({ aud: 'other', iss: 'https://securetoken.google.com/other' }), 401],
    ['expired', token({ exp: s - 5 }), 401], ['nothing', undefined, 401],
  ];
  for (const [who, t, status] of out) for (const body of [{ action: 'list' }, { action: 'tap', key: 'a', tap: 'yes' }, { action: 'result', id: 1 }]) expect([who, (await post({ token: t, ...body })).status]).toEqual([who, status]);
  expect(asked).toEqual([]);
});
test('no owner list set means nobody', async () => {
  for (const v of ['', ' , ']) { process.env.NB_OWNER_EMAILS = v; expect((await post({ token: token(), action: 'list' })).status).toBe(403); }
  delete process.env.NB_OWNER_EMAILS; expect((await post({ token: token(), action: 'list' })).status).toBe(403);
});
test('only the four buttons and the checkbox can be asked for; there is no kill', async () => {
  for (const tap of ['yes', 'unyes', 'down', 'back', 'sent', 'unsent']) expect((await post({ token: token(), action: 'tap', key: 'a@b.co', tap })).status).toBe(200);
  expect(asked[0]).toEqual({ k: 'k-test', op: 'tap', arg: { key: 'a@b.co', action: 'yes' } }); asked = [];
  // Send on a first email: only with the 16-character fingerprint of the email the page showed. Anything else never reaches the Mac.
  expect((await post({ token: token(), action: 'tap', key: 'a@b.co', tap: 'send:0123456789abcdef' })).status).toBe(200);
  expect(asked).toEqual([{ k: 'k-test', op: 'tap', arg: { key: 'a@b.co', action: 'send:0123456789abcdef' } }]); asked = [];
  for (const tap of ['send', 'send:', 'send:xyz', 'send:0123456789abcde', 'send:0123456789abcdef0', 'send:0123456789ABCDEF', 'send:0123456789abcdef:again', ' send:0123456789abcdef', 'send:0123456789abcdef\n', ['send:0123456789abcdef']]) expect([tap, (await post({ token: token(), action: 'tap', key: 'a@b.co', tap })).status]).toEqual([tap, 400]);
  // The tick on the samples page: the business, and the fingerprint of the two sites he looked at. An untick needs no fingerprint.
  for (const tap of ['approve:north-winds:0123456789abcdef', 'unapprove:north-winds']) expect((await post({ token: token(), action: 'tap', key: 'a@b.co', tap })).status).toBe(200);
  expect(asked.map((a) => (a.arg as Obj).action)).toEqual(['approve:north-winds:0123456789abcdef', 'unapprove:north-winds']); asked = [];
  for (const tap of ['approve', 'approve:x', 'approve:x:', 'approve:../x:0123456789abcdef', 'approve:X:0123456789abcdef', 'approve:x:0123456789abcdef\n', 'unapprove:', 'unapprove:x:0123456789abcdef', 'unapprove:x y', `unapprove:${'x'.repeat(41)}`]) expect([tap, (await post({ token: token(), action: 'tap', key: 'a@b.co', tap })).status]).toEqual([tap, 400]);
  expect((await post({ token: token({ email: 'pat@example.com' }), action: 'tap', key: 'a@b.co', tap: 'approve:x:0123456789abcdef' })).status).toBe(403);
  expect(asked).toEqual([]);
  for (const b of [{ action: 'tap', key: 'a', tap: 'kill' }, { action: 'tap', key: '', tap: 'yes' }, { action: 'tap', key: 'x'.repeat(201), tap: 'yes' }, { action: 'result', id: '1' }, { action: 'push' }, {}]) expect((await post({ token: token(), ...b })).status).toBe(400);
  expect(asked).toEqual([]);
});
test('a repeat job: do it now, pause, resume, and nothing else; those three never reach a business', async () => {
  for (const tap of ['run', 'pause', 'resume']) expect((await post({ token: token(), action: 'tap', key: 'repeat:R1', tap })).status).toBe(200);
  expect(asked[0]).toEqual({ k: 'k-test', op: 'tap', arg: { key: 'repeat:R1', action: 'run' } }); asked = [];
  for (const [key, tap] of [['repeat:R1', 'remove'], ['repeat:R1', 'yes'], ['repeat:R1', 'send:0123456789abcdef'], ['a@b.co', 'run'], ['repeat:', 'run'], ['repeat:R1 x', 'run'], ['repeat:R1\n', 'run']]) expect([key, tap, (await post({ token: token(), action: 'tap', key, tap })).status]).toEqual([key, tap, 400]);
  expect(asked).toEqual([]);
});
test('Buddy\'s two files: saved with the version the page had open, and no other file or button', async () => {
  const tap = 'save:0123456789abcdef', send = async (o: Obj) => (await post({ token: token(), action: 'tap', key: 'file:soul', tap, text: 'Be kind.', ...o })).status;
  for (const key of ['file:soul', 'file:personality']) expect(await send({ key })).toBe(200);
  expect(asked[0]).toEqual({ k: 'k-test', op: 'tap', arg: { key: 'file:soul', action: tap, text: 'Be kind.' } }); asked = [];
  for (const o of [{ text: '' }, { text: ' \n' }, { text: undefined }, { text: ['x'] }, { text: 'x'.repeat(20_001) }, { tap: 'save' }, { tap: 'save:xyz' }, { tap: 'run' }, { tap: 'yes' }, { key: 'file:rules' }, { key: 'file:soul\n' }, { key: 'a@b.co' }]) expect([o, await send(o)]).toEqual([o, 400]);
  expect((await post({ token: token({ email: 'pat@example.com' }), action: 'tap', key: 'file:soul', tap, text: 'Mine now.' })).status).toBe(403);
  expect(asked).toEqual([]);
});
test('the samples tab: only the owner gets the cookie, and signing out takes it away', async () => {
  const key = process.env.NB_SAMPLES_KEY = 's'.repeat(40);
  const r = await post({ token: token(), action: 'samples' }), c = r.headers.get('set-cookie')!, [, end, sig] = /^nb_samples=(\d{13})\.([\w-]{43}); /.exec(c)!;
  expect(r.status).toBe(200); expect(sig).toBe(createHmac('sha256', key).update(`samples.${end}`).digest('base64url'));
  expect(Number(end) - Date.now()).toBeLessThanOrEqual(12 * 3600_000);
  for (const w of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/samples']) expect(c).toContain(w);
  for (const t of [token({ email: 'pat@example.com' }), token({ firebase: { sign_in_provider: 'password' } }), undefined]) { const n = await post({ token: t, action: 'samples' }); expect(n.status).toBeGreaterThan(400); expect(n.headers.get('set-cookie')).toBeNull(); }
  expect((await post({ action: 'leave' })).headers.get('set-cookie')).toContain('nb_samples=; Path=/samples; Max-Age=0');
  delete process.env.NB_SAMPLES_KEY; const off = await post({ token: token(), action: 'samples' }); expect(off.status).toBe(503); expect(off.headers.get('set-cookie')).toBeNull();
  expect(asked).toEqual([]);
});
test('a database problem gives one plain sentence and no key', async () => {
  db = 403; const r = await post({ token: token(), action: 'list' }); expect(r.status).toBe(502); expect(await r.text()).not.toContain('k-test');
  expect(GET().status).toBe(405);
});
test('the page and the repo hold no client, no owner email, and no link to the page', () => {
  for (const f of ['clients.html', 'clients.js', 'lib/owner.ts', 'api/clients.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/@(gmail|northbound-dev)\.com/);
  for (const f of ['sitemap.xml', 'robots.txt', 'index.html']) expect(readFileSync(f, 'utf8')).not.toMatch(/\/clients\b/);
  const h = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.find((x: Obj) => x.source === '/clients(.html)?').headers.map((x: Obj) => `${x.key}: ${x.value}`).join('\n');
  expect(h).toContain('noindex'); expect(h).toContain('no-store'); expect(h).toContain("frame-ancestors 'none'");
});
