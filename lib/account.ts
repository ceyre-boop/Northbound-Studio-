/* lib/account.ts — who is asking: a customer's Northbound account (Firebase Auth) and the plan it belongs to.
 *
 * Customers sign in to Firebase (project northbound-c659f) with Google or an email and password. The password goes
 * from their page or app straight to Google: this server never sees one. What arrives here is Firebase's ID token,
 * and verifyIdToken checks it the way Google documents: RS256, signed by one of Google's current keys, for our
 * project, not expired. The email is NOT proof of anything (nobody confirms it): a plan
 * opens only through its secret key and the nb_uid the claim writes. Never give an account something for its email alone.
 *
 * The link between account and plan is one word on the Stripe customer: metadata nb_uid = the Firebase user id. One
 * key belongs to one account. If the wrong person claimed a key, clearing nb_uid is not enough: a Mac that already
 * has the key keeps checking with the key alone. In Stripe, also change nb_license, to the same new key on the
 * customer AND its subscription, and send the customer that new key.
 */
import { X509Certificate, verify, type KeyObject } from 'node:crypto';
import { decide, findCustomer, noteDevice, stripe, StripeError, subscriptionsFor, type Customer, type Payload } from './license.js';

export const FIREBASE_PROJECT = 'northbound-c659f';
export const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT}`;
const SKEW_S = 60;
const UID_RE = /^[A-Za-z0-9_-]{6,128}$/; // goes into a Stripe search, so nothing that could end the quote

export type Account = { uid: string; email: string };
/** `code` is for the page and the app; `message` is for the customer to read. */
export class AccountError extends Error { constructor(public code: string, message: string, public status: number) { super(message); } }

const BAD_TOKEN = () => new AccountError('signed_out', 'Please sign in again.', 401);

let certs: { keys: Map<string, KeyObject>; until: number; at: number } | null = null;
export function forgetCerts(): void { certs = null; } // for tests

async function loadCerts(now: number) {
  const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Google's sign-in keys answered ${res.status}`);
  const body = (await res.json()) as Record<string, string>;
  const keys = new Map(Object.entries(body).map(([kid, pem]) => [kid, new X509Certificate(pem).publicKey]));
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 300);
  certs = { keys, until: now + maxAge * 1000, at: now };
  return certs;
}
async function certFor(kid: string, now: number): Promise<KeyObject | undefined> {
  const c = certs && now < certs.until ? certs : await loadCerts(now);
  // A key we don't know: Google may have just added it. Ask again, but at most once a minute.
  return c.keys.get(kid) ?? (now - c.at > 60_000 ? (await loadCerts(now)).keys.get(kid) : undefined);
}

const part = (s: string): Record<string, unknown> => {
  const v = JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  if (!v || typeof v !== 'object') throw new Error('not an object');
  return v;
};

/** The account behind a Firebase ID token, or an AccountError. */
export async function verifyIdToken(token: unknown, now = Date.now()): Promise<Account> {
  if (typeof token !== 'string' || token.length > 8000) throw BAD_TOKEN();
  const bits = token.split('.');
  if (bits.length !== 3) throw BAD_TOKEN();
  let head: Record<string, unknown>, p: Record<string, unknown>;
  try { head = part(bits[0]); p = part(bits[1]); } catch { throw BAD_TOKEN(); }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') throw BAD_TOKEN();
  const key = await certFor(head.kid, now);
  if (!key || !verify('RSA-SHA256', Buffer.from(`${bits[0]}.${bits[1]}`), key, Buffer.from(bits[2], 'base64url'))) throw BAD_TOKEN();
  const s = now / 1000;
  const past = (v: unknown) => typeof v === 'number' && v <= s + SKEW_S;
  if (p.aud !== FIREBASE_PROJECT || p.iss !== ISSUER || typeof p.exp !== 'number' || p.exp <= s || !past(p.iat) || !past(p.auth_time)) throw BAD_TOKEN();
  if (typeof p.sub !== 'string' || !UID_RE.test(p.sub)) throw BAD_TOKEN();
  if (typeof p.email !== 'string' || !p.email) throw BAD_TOKEN();
  return { uid: p.sub, email: p.email };
}

/* ---- the plan behind an account ---------------------------------------------------------------------------------- */

const NO_KEY = () => new AccountError('unknown_key', 'That license key isn’t recognised. If you just paid, give it a minute and try again; otherwise check the key in your email.', 404);
const TAKEN = () => new AccountError('key_taken', 'That license key already belongs to another Northbound account. Sign in with the email you used the first time, or write to support@northbound-dev.com.', 409);

const fresh = async (id: string) => (await stripe(`customers/${encodeURIComponent(id)}`)) as Customer;

/** What this customer's plan unlocks right now. */
export async function planOf(customer: Customer, now = Date.now()): Promise<Payload> {
  const key = customer.metadata.nb_license;
  const { subs, unpaidSince } = await subscriptionsFor(customer, key);
  return decide({ key, customer, subs, unpaidSince, now });
}

/** Who made this payment, for someone who just came back from paying (their address bar carries the Stripe session, long
    and random, known only to them). So a purchase email in spam locks nobody out, and Stripe's slow search isn't needed. */
export async function paidCustomer(session: unknown, now = Date.now()): Promise<Customer> {
  const id = String(session ?? '');
  const lost = new AccountError('unknown_payment', 'We couldn’t match that payment. Use the license key from your email, or write to support@northbound-dev.com.', 404);
  if (!/^cs_(live|test)_[A-Za-z0-9]{10,250}$/.test(id)) throw lost;
  const s = await stripe(`checkout/sessions/${id}`).catch((e) => { throw e instanceof StripeError && e.status === 404 ? lost : e; });
  if (s.metadata?.nb_kind !== 'automations' || s.status !== 'complete' || s.payment_status === 'unpaid' || !(s.created * 1000 > now - 7 * 86_400_000)) throw lost;
  const payer = typeof s.customer === 'string' ? s.customer : s.customer?.id;
  const customer = payer ? await fresh(payer) : null;
  if (!customer?.metadata?.nb_license) throw new AccountError('not_yet', 'Your payment went through. Your plan is being set up: try again in a minute.', 409); // the webhook makes it
  return customer;
}

/** Tie a key to an account. The same account can do it again; anyone else is refused. `holder`: when we already know whose key it is. */
export async function claim(account: Account, key: string, holder?: Customer): Promise<Customer> {
  const found = holder ?? await findCustomer(key);
  if (!found) throw NO_KEY();
  const c = await fresh(found.id); // the search index runs behind; the customer itself never does
  if (c.deleted || c.metadata?.nb_license !== key) throw NO_KEY();
  if (c.metadata.nb_uid === account.uid) return c;
  if (c.metadata.nb_uid) throw TAKEN();
  await stripe(`customers/${encodeURIComponent(c.id)}`, { 'metadata[nb_uid]': account.uid });
  const after = await fresh(c.id);
  if (after.metadata?.nb_uid !== account.uid) throw TAKEN(); // two accounts at the same second: the last write has it
  return after;
}

/** The account's customer and plan; the best one when it holds several. `key` (just claimed) skips the search delay. */
export async function planFor(account: Account, o: { key?: string; customer?: Customer; device?: string; now?: number } = {}): Promise<{ customer: Customer; payload: Payload } | null> {
  const mine = (c: Customer | null) => !!c && !c.deleted && c.metadata?.nb_uid === account.uid && !!c.metadata.nb_license;
  let list: Customer[] = [];
  if (o.customer) list = [o.customer];
  else if (o.key) {
    const c = await findCustomer(o.key);
    if (c) list = [await fresh(c.id)];
  } else {
    list = (await stripe(`customers/search?query=${encodeURIComponent(`metadata['nb_uid']:'${account.uid}'`)}&limit=10`)).data ?? [];
    // Claimed seconds ago, so not in the search yet: the customer paid with this same email most of the time.
    if (!list.some(mine)) list = (await stripe(`customers?email=${encodeURIComponent(account.email)}&limit=20`)).data ?? [];
  }
  const plans = [];
  for (const customer of list.filter(mine)) plans.push({ customer, payload: await planOf(customer, o.now) });
  const rank = { active: 3, past_due: 2, revoked: 1, unknown: 0 };
  const best = plans.sort((a, b) => rank[b.payload.status] - rank[a.payload.status])[0] ?? null;
  if (best && o.device) await noteDevice(best.customer, o.device);
  return best;
}

/* ---- the app file, in a private GitHub repo ------------------------------------------------------------------------ */

export const APP_REPO = 'ceyre-boop/northbound-app';

/** A short-lived link to the newest finished release's Mac download (the .dmg; older releases have a .zip), or null when there isn't one yet. Drafts and
    pre-releases don't count (GitHub's "latest" skips them): an app Apple hasn't approved is published as a
    pre-release, so it can't reach a customer. */
export async function appDownload(token: string): Promise<{ url: string; version: string; name: string } | null> {
  const headers = { Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'northbound-site' };
  const rel = await fetch(`https://api.github.com/repos/${APP_REPO}/releases/latest`, { headers: { ...headers, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
  if (rel.status === 404) return null;
  if (!rel.ok) throw new Error(`GitHub releases answered ${rel.status}`);
  const r = (await rel.json()) as { tag_name?: string; assets?: { id: number; name: string }[] };
  const asset = r.assets?.find((a) => a.name.endsWith('.dmg')) ?? r.assets?.find((a) => a.name.endsWith('.zip'));
  if (!asset) return null;
  const file = await fetch(`https://api.github.com/repos/${APP_REPO}/releases/assets/${Number(asset.id)}`, { headers: { ...headers, Accept: 'application/octet-stream' }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  const url = file.headers.get('location') ?? '';
  let host = '';
  try { const u = new URL(url); if (u.protocol === 'https:') host = u.hostname; } catch { /* no link */ }
  if (!host.endsWith('.githubusercontent.com')) throw new Error(`GitHub gave no download link (${file.status})`);
  return { url, version: String(r.tag_name ?? '').replace(/^v/, ''), name: asset.name };
}
