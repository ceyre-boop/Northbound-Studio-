/* lib/owner.ts — the locked page only Northbound's owner opens (/clients), and the copy of the client tracker behind it.
 *
 * Who gets in: an account's email alone proves nothing (lib/account.ts), so all three must hold: signed in WITH GOOGLE
 * this time (not a password), Google says the email is confirmed, and the email is on the list in the NB_OWNER_EMAILS
 * setting. No list = nobody.
 *
 * Where the list of clients is: on the owner's Mac, which keeps a copy in our database (private tables, reachable only
 * through one function that refuses without NB_TRACKER_KEY). Nothing about a client is ever in this repo or in the page.
 */
import { createHmac } from 'node:crypto';
import { AccountError, verifyIdToken } from './account.js';

/** Public by design: they say which database, and open nothing without the key. */
const DB = 'https://kvnvopieewlozpzriggu.supabase.co', DB_PUBLIC = 'sb_publishable_ulxY26MDDxbCdDFmaJRDOA_ghf31Tdq';

export async function verifyOwner(token: unknown, now = Date.now()): Promise<void> {
  const { email } = await verifyIdToken(token, now); // throws unless Google signed every word of it
  const p = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
  const owners = (process.env.NB_OWNER_EMAILS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  if (p.email_verified !== true || p.firebase?.sign_in_provider !== 'google.com' || !owners.includes(email.toLowerCase()))
    throw new AccountError('private', 'This page is private.', 403);
}

/** The cookie that opens /samples (a private project of its own; its gate.ts checks this same signature). 12 hours. */
export function samplesCookie(now = Date.now()): string {
  const end = now + 12 * 3600_000, sig = createHmac('sha256', process.env.NB_SAMPLES_KEY!).update(`samples.${end}`).digest('base64url');
  return `nb_samples=${end}.${sig}; Path=/samples; Max-Age=43200; HttpOnly; Secure; SameSite=Strict`;
}
export const NO_SAMPLES = 'nb_samples=; Path=/samples; Max-Age=0; HttpOnly; Secure; SameSite=Strict';

export async function tracker(op: 'read' | 'tap' | 'result', arg: Record<string, unknown> = {}): Promise<any> {
  const r = await fetch(`${DB}/rest/v1/rpc/nb_tracker`, {
    method: 'POST', headers: { apikey: DB_PUBLIC, 'content-type': 'application/json' },
    body: JSON.stringify({ k: process.env.NB_TRACKER_KEY, op, arg }), signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`the tracker's database answered ${r.status}`);
  return r.json();
}
