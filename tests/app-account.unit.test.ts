/* tests/app-account.unit.test.ts — customer accounts (lib/account.ts, api/app.ts) and the email that leads to them,
 * against a fake Stripe, a fake GitHub and a pretend Google that signs with a certificate made for this run.
 *
 * What these pin:
 *   - only a real, current, our-project token with a confirmed email gets in;
 *   - one key = one account, and the owner can repeat a claim safely;
 *   - sign-in gives the same signed answer the app already knows how to read;
 *   - no active plan, no download; nothing is offered until a finished release and the GitHub token exist;
 *   - keys, tokens and emails never reach the logs;
 *   - the purchase email keeps its old words until NB_APP_DOWNLOAD_URL is set.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { createPublicKey, createSign, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GET as appGET, POST as appPOST } from '../api/app.ts';
import { CERTS_URL, forgetCerts } from '../lib/account.ts';
import { resetLimits } from '../lib/guard.ts';
import { keyEmail, keyEmailHtml, publicKeyOf } from '../lib/license.ts';

type Obj = Record<string, any>;
const SEED = randomBytes(32).toString('base64url');
const KEY = 'NB-ABCDE-FGHJK-MNPQR-STVWX', KEY2 = 'NB-22222-33333-44444-55555';
const DAY = 86_400_000;

let google: { pem: string; cert: string }, stranger: { pem: string; cert: string };
function certificate() {
  const dir = mkdtempSync(join(tmpdir(), 'nb-cert-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k'), '-out', join(dir, 'c'), '-days', '2', '-subj', '/CN=test'], { stdio: 'ignore' });
    return { pem: readFileSync(join(dir, 'k'), 'utf8'), cert: readFileSync(join(dir, 'c'), 'utf8') };
  } finally { rmSync(dir, { recursive: true }); }
}
beforeAll(() => { google = certificate(); stranger = certificate(); });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(over: Obj = {}, o: { head?: Obj; pem?: string } = {}) {
  const s = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...o.head })}.${b64({
    iss: 'https://securetoken.google.com/northbound-c659f', aud: 'northbound-c659f', sub: 'uidPat0001', auth_time: s - 30, iat: s - 30, exp: s + 3600,
    email: 'pat@example.com', email_verified: true, ...over,
  })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(o.pem ?? google.pem).toString('base64url')}`;
}

/* ---- the fakes ---- */
let customers: Obj[] = [], subs: Obj[] = [], release: Obj | null = null, assetTo = '', writes: string[] = [], certFetches = 0, servedKid = 'k1';
let searchSeesUid = true, mailUp = true, mails: Obj[] = [];
async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  if (String(input) === CERTS_URL) { certFetches++; return Response.json({ [servedKid]: google.cert }, { headers: { 'cache-control': 'public, max-age=20000' } }); }
  if (url.host === 'api.github.com') {
    expect((init.headers as Obj).Authorization).toBe('Bearer gh_fake');
    if (url.pathname.endsWith('/releases/latest')) return release ? Response.json(release) : new Response('', { status: 404 });
    expect(init.redirect).toBe('manual');
    return new Response(null, { status: 302, headers: { location: assetTo } });
  }
  if (url.host === 'api.resend.com') { mails.push(JSON.parse(String(init.body))); return mailUp ? Response.json({ id: 'm1' }) : Response.json({ message: 'down' }, { status: 500 }); }
  if (url.host !== 'api.stripe.com') throw new Error(`unexpected fetch ${url}`);
  const path = url.pathname.replace('/v1/', '');
  if (path === 'customers/search') {
    const m = url.searchParams.get('query')!.match(/^metadata\['(\w+)'\]:'([^']*)'$/)!;
    return Response.json({ data: m[1] === 'nb_uid' && !searchSeesUid ? [] : customers.filter((c) => c.metadata[m[1]] === m[2]) });
  }
  if (path === 'customers') return Response.json({ data: customers.filter((c) => c.email === url.searchParams.get('email')) });
  const m = path.match(/^customers\/(.+)$/);
  if (m) {
    const c = customers.find((x) => x.id === m[1])!;
    if (init.method === 'POST') for (const [k, v] of new URLSearchParams(String(init.body))) { writes.push(k); c.metadata[k.match(/^metadata\[(.+)\]$/)![1]] = v; }
    return Response.json(structuredClone(c));
  }
  if (path === 'subscriptions') return Response.json({ data: subs.filter((s) => s.customer === url.searchParams.get('customer')) });
  throw new Error(`fake Stripe has no ${path}`);
}

let realFetch: typeof fetch, logged = '';
let quiet: ReturnType<typeof spyOn>[] = [];
const keep = (...a: unknown[]) => { logged += a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') + '\n'; };
beforeEach(() => {
  resetLimits(); forgetCerts();
  customers = [{ id: 'cus_pat', email: 'pat@example.com', metadata: { nb_license: KEY, nb_apps: 'lead-catcher', nb_business: 'Pat’s Plumbing' } }];
  subs = [{ id: 'sub_1', customer: 'cus_pat', status: 'active', metadata: { nb_license: KEY }, latest_invoice: null }];
  release = null; assetTo = 'https://release-assets.githubusercontent.com/x?sig=1'; writes = []; certFetches = 0; servedKid = 'k1'; searchSeesUid = true; mailUp = true; mails = []; logged = '';
  realFetch = globalThis.fetch; globalThis.fetch = fakeFetch as typeof fetch;
  Object.assign(process.env, { NB_LICENSE_SIGNING_KEY: SEED, STRIPE_SECRET_KEY: 'sk_test_fake', NB_APP_GITHUB_TOKEN: 'gh_fake', RESEND_API_KEY: 're_fake' });
  quiet = (['log', 'warn', 'error'] as const).map((k) => spyOn(console, k).mockImplementation(keep));
});
afterEach(() => {
  globalThis.fetch = realFetch; for (const s of quiet) s.mockRestore();
  delete process.env.NB_APP_GITHUB_TOKEN; delete process.env.NB_APP_DOWNLOAD_URL;
  for (const secret of [KEY, KEY2, 'example.com', 'uidPat', 'eyJ', 'gh_fake', 'sig=1']) expect(logged).not.toContain(secret);
});

async function call(body: Obj, ip = '1.1.1.1') {
  const r = await appPOST(new Request('https://northbound-dev.com/api/app', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify(body) }));
  expect(r.headers.get('cache-control')).toBe('no-store');
  return { status: r.status, body: (await r.json()) as Obj };
}
const claimIt = (t = token(), key = KEY) => call({ action: 'claim', token: t, key });
function launcherReads(s: Obj) {
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(publicKeyOf(SEED), 'base64url')]);
  expect(verify(null, Buffer.from(s.license), createPublicKey({ key: der, format: 'der', type: 'spki' }), Buffer.from(s.sig, 'base64url'))).toBe(true);
  return JSON.parse(Buffer.from(s.license, 'base64url').toString());
}

describe('who gets in', () => {
  const s = Math.floor(Date.now() / 1000);
  const bad: [string, () => unknown][] = [
    ['nothing', () => undefined], ['rubbish', () => 'a.b.c'], ['an object', () => ({ $gt: '' })],
    ['signed by someone else', () => token({}, { pem: stranger.pem })],
    ['not signed', () => `${b64({ alg: 'none', kid: 'k1' })}.${token().split('.')[1]}.`],
    ['another algorithm', () => token({}, { head: { alg: 'HS256' } })],
    ['a made-up key id', () => token({}, { head: { kid: '__proto__' } })],
    ['edited after signing', () => { const [h, , g] = token().split('.'); return `${h}.${token({ sub: 'uidOther01' }).split('.')[1]}.${g}`; }],
    ['expired', () => token({ exp: s - 5 })], ['issued in the future', () => token({ iat: s + 900 })],
    ['another project', () => token({ aud: 'other', iss: 'https://securetoken.google.com/other' })],
    ['another issuer', () => token({ iss: 'https://evil.example' })],
    ['an odd user id', () => token({ sub: "x' OR metadata['nb_apps']:'all" })],
  ];
  for (const [name, make] of bad) test(`refused: ${name}`, async () => {
    for (const action of ['claim', 'signin', 'download']) {
      const r = await call({ action, token: make(), key: KEY });
      expect([r.status, r.body.code]).toEqual([401, 'signed_out']);
    }
    expect(writes).toEqual([]);
  });
  test('refused: an email nobody confirmed', async () => {
    const r = await claimIt(token({ email_verified: false }));
    expect([r.status, r.body.code]).toEqual([403, 'confirm_email']);
    expect(writes).toEqual([]);
  });
  test('Google’s keys are kept, and fetched again when it starts using a new one', async () => {
    await claimIt(); await call({ action: 'signin', token: token() });
    expect(certFetches).toBe(1);
    servedKid = 'k2';
    expect((await call({ action: 'signin', token: token({}, { head: { kid: 'k2' } }) })).status).toBe(401); // asked under a minute ago
    const later = spyOn(Date, 'now').mockReturnValue(Date.now() + 120_000);
    try { expect((await call({ action: 'signin', token: token({}, { head: { kid: 'k2' } }) })).status).toBe(200); } finally { later.mockRestore(); }
    expect(certFetches).toBe(2);
  });
});

describe('confirming an email with a code', () => {
  const raw = (over: Obj = {}) => token({ email_verified: false, ...over });
  const send = (t = raw(), ip?: string) => call({ action: 'sendcode', token: t }, ip);
  const code = () => /\b\d{6}\b/.exec(mails.at(-1)!.text)![0];
  const later = async (ms: number, fn: () => Promise<void>) => { const s = spyOn(Date, 'now').mockReturnValue(Date.now() + ms); try { await fn(); } finally { s.mockRestore(); } };

  test('the code goes to the account’s own address from our domain, and opens the claim', async () => {
    expect((await send()).body).toEqual({ ok: true });
    expect(mails[0]).toMatchObject({ to: ['pat@example.com'], from: 'Northbound Studio <hello@northbound-dev.com>' });
    expect(mails[0].text + mails[0].html).not.toContain('http');
    const r = await call({ action: 'confirm', token: raw(), code: ` ${code().slice(0, 3)} ${code().slice(3)}` });
    expect(r.status).toBe(200);
    expect((await call({ action: 'claim', token: raw(), key: KEY, proof: r.body.proof })).status).toBe(200);
    // From here the plan knows the account: the app signs in with no code and no proof.
    expect((await call({ action: 'signin', token: raw(), device: 'mac-1' })).status).toBe(200);
    expect(logged).not.toContain(code());
  });
  test('a code or proof is worth nothing for another account, another email, or later', async () => {
    await send();
    const c = code(), { proof } = (await call({ action: 'confirm', token: raw(), code: c })).body;
    for (const t of [raw({ sub: 'uidOther01' }), raw({ email: 'other@example.com' })]) {
      expect((await call({ action: 'confirm', token: t, code: c })).body.code).toBe('bad_code');
      expect((await call({ action: 'claim', token: t, key: KEY, proof })).body.code).toBe('confirm_email');
    }
    for (const bad of ['', 'x', '9999999999999.x', `${proof}.x`, proof.replace(/^\d/, '9'), { a: 1 }]) expect((await call({ action: 'claim', token: raw(), key: KEY, proof: bad })).body.code).toBe('confirm_email');
    await later(31 * 60_000, async () => { expect((await call({ action: 'confirm', token: raw(), code: c })).body.code).toBe('bad_code'); });
    await later(25 * 3_600_000, async () => { const s = Math.floor(Date.now() / 1000); expect((await call({ action: 'claim', token: raw({ exp: s + 60 }), key: KEY, proof })).body.code).toBe('confirm_email'); });
    expect(writes).toEqual([]);
  });
  test('guessing is stopped, also when the next guess is right', async () => {
    await send();
    const wrong = code() === '000000' ? '000001' : '000000';
    for (let i = 0; i < 8; i++) expect((await call({ action: 'confirm', token: raw(), code: wrong })).body.code).toBe('bad_code');
    expect((await call({ action: 'confirm', token: raw(), code: code() })).status).toBe(429);
  });
  test('it can’t be used to flood someone, and a failed send says so', async () => {
    await send(); expect((await send()).status).toBe(429); expect(mails.length).toBe(1);
    for (let i = 0; i < 12; i++) await send(raw({ sub: `uidFlood${10 + i}` }), '3.3.3.3');
    expect(mails.length).toBe(9);
    mailUp = false;
    expect((await send(raw({ sub: 'uidDown001' }), '4.4.4.4')).body.code).toBe('mail_failed');
  });
  test('no code for an email Google already confirmed', async () => {
    expect((await send(token())).body).toEqual({ ok: true }); expect(mails).toEqual([]);
  });
});

describe('one key, one account', () => {
  test('claim ties the key; doing it again is fine; a second account is refused', async () => {
    expect((await claimIt()).body).toEqual({ ok: true, plan: { status: 'active', business: 'Pat’s Plumbing', apps: ['lead-catcher'] } });
    expect(customers[0].metadata.nb_uid).toBe('uidPat0001');
    expect((await claimIt()).status).toBe(200);
    expect(writes).toEqual(['metadata[nb_uid]']);
    const other = await claimIt(token({ sub: 'uidOther01', email: 'other@example.com' }));
    expect([other.status, other.body.code]).toEqual([409, 'key_taken']);
    expect(customers[0].metadata.nb_uid).toBe('uidPat0001');
  });
  test('two accounts at the same moment: at most one is told yes, and it is the one saved', async () => {
    const r = await Promise.all([claimIt(token({ sub: 'uidAAAAAA' })), claimIt(token({ sub: 'uidBBBBBB' }))]);
    const won = ['uidAAAAAA', 'uidBBBBBB'].filter((_, i) => r[i].status === 200);
    expect(won).toEqual([customers[0].metadata.nb_uid]);
  });
  test('a wrong key says so, and guessing is stopped after ten', async () => {
    expect((await claimIt(token(), 'nonsense')).body.code).toBe('bad_key');
    for (let i = 0; i < 10; i++) expect((await claimIt(token(), KEY2)).body.code).toBe('unknown_key');
    expect((await claimIt()).status).toBe(429);
    expect((await call({ action: 'claim', token: token(), key: KEY }, '2.2.2.2')).status).toBe(200);
  });
});

describe('signing in to the app', () => {
  test('gives the signed answer the app reads, and remembers the Mac', async () => {
    await claimIt();
    const r = await call({ action: 'signin', token: token(), device: 'mac-1234' });
    expect(launcherReads(r.body)).toMatchObject({ key: KEY, status: 'active', apps: ['lead-catcher'] });
    expect(Object.keys(customers[0].metadata).some((k) => k.includes('device'))).toBe(true);
  });
  test('works in the seconds before Stripe’s search has caught up', async () => {
    await claimIt(); searchSeesUid = false;
    expect((await call({ action: 'signin', token: token() })).status).toBe(200);
  });
  test('the same email on someone else’s plan is not enough: the account must have claimed it', async () => {
    const r = await call({ action: 'signin', token: token() });
    expect([r.status, r.body.code]).toEqual([404, 'no_plan']);
  });
  test('an ended plan still signs in, locked; a running one wins over it', async () => {
    await claimIt(); subs[0].status = 'canceled';
    expect(launcherReads((await call({ action: 'signin', token: token() })).body).status).toBe('revoked');
    customers.push({ id: 'cus_2', email: 'pat@example.com', metadata: { nb_license: KEY2, nb_apps: 'all', nb_business: 'Pat', nb_uid: 'uidPat0001' } });
    subs.push({ id: 'sub_2', customer: 'cus_2', status: 'active', metadata: { nb_license: KEY2 }, latest_invoice: null });
    expect(launcherReads((await call({ action: 'signin', token: token() })).body)).toMatchObject({ key: KEY2, status: 'active' });
  });
});

describe('downloading', () => {
  const ready = () => { release = { tag_name: 'v1.0.0', assets: [{ id: 6, name: 'notes.txt' }, { id: 7, name: 'Northbound-1.0.0.zip' }] }; };
  const get = (o: Obj = {}) => call({ action: 'download', token: token(), ...o });
  test('an active plan gets GitHub’s short-lived link, also right after claiming', async () => {
    ready(); await claimIt();
    const want = { url: assetTo, version: '1.0.0', name: 'Northbound-1.0.0.zip' };
    expect((await get()).body).toEqual(want);
    searchSeesUid = false; customers[0].email = 'billing@example.com';
    expect((await get({ key: KEY })).body).toEqual(want);
  });
  test('someone else’s key doesn’t open it', async () => {
    ready(); await claimIt();
    expect((await call({ action: 'download', token: token({ sub: 'uidOther01' }), key: KEY })).body.code).toBe('no_plan');
  });
  test('an ended plan gets no download', async () => {
    ready(); await claimIt(); subs[0].status = 'canceled';
    expect((await get()).status).toBe(403);
  });
  test('no finished release, or no GitHub token: a plain "not open yet"', async () => {
    await claimIt();
    expect((await get()).body.code).toBe('not_ready');
    ready(); delete process.env.NB_APP_GITHUB_TOKEN;
    expect((await get()).body.code).toBe('not_ready');
  });
  test('a link that isn’t GitHub’s file host is never passed on', async () => {
    ready(); await claimIt();
    for (const bad of ['', 'http://release-assets.githubusercontent.com/x', 'https://evil.example/x', 'https://githubusercontent.com.evil.example/x']) {
      assetTo = bad;
      expect((await get()).status).toBe(502);
    }
  });
});

test('only POST, only known actions, and only when it is set up', async () => {
  expect(appGET().status).toBe(405);
  expect((await call({ action: 'delete', token: token() })).status).toBe(400);
  delete process.env.STRIPE_SECRET_KEY;
  expect((await call({ action: 'signin', token: token() })).status).toBe(503);
});

describe('the purchase email', () => {
  const o = { name: '<b>Pat</b> Jones', key: KEY, apps: ['all'] };
  test('keeps today’s words until the download is open', () => {
    expect(keyEmail(o)).toContain('Colin will send it to you and help you set it up today.');
    expect(keyEmail(o)).toContain('the key is how the app knows your plan');
    expect(keyEmailHtml(o)).toBeUndefined();
  });
  test('then leads with the button, with the name made safe', () => {
    process.env.NB_APP_DOWNLOAD_URL = 'https://northbound-dev.com/get';
    expect(keyEmail(o)).toContain('Get the Northbound app: https://northbound-dev.com/get');
    expect(keyEmail(o)).not.toContain('Colin will send');
    expect(keyEmailHtml(o)).toContain('<a href="https://northbound-dev.com/get"');
    expect(keyEmailHtml(o)).toContain('Hi &lt;b&gt;Pat&lt;/b&gt;,');
  });
});
