/* lib/confirm.ts — proving an email is yours with a 6-digit code, sent from northbound-dev.com.
 *
 * Google's own confirm mail comes from northbound-c659f.firebaseapp.com with a long raw link, and it landed in spam.
 * This one goes the same way as the purchase email (Resend, signed for our domain) and has no link in it.
 *
 * Nothing is stored. The code is computed from the account, its email and the quarter hour; a right code is swapped
 * for a proof (a day long, for that account and email only) that `claim` in api/app.ts asks for. After the claim the
 * plan itself remembers the account (nb_uid), so the code is needed once.
 */
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { Account } from './account.js';

const WINDOW = 15 * 60_000, PROOF_MS = 24 * 3_600_000;
const mac = (seed: string, what: string, a: Account, n: number) =>
  createHmac('sha256', Buffer.from(hkdfSync('sha256', seed, '', 'northbound email confirm v1', 32)))
    .update(JSON.stringify([what, a.uid, a.email.toLowerCase(), n])).digest();
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

const codeAt = (seed: string, a: Account, slot: number) => String(mac(seed, 'code', a, slot).readUInt32BE(0) % 1_000_000).padStart(6, '0');
export const codeFor = (seed: string, a: Account, now = Date.now()) => codeAt(seed, a, Math.floor(now / WINDOW));

/** Right for 15 to 30 minutes: this quarter hour's code, or the one before it. */
export function codeOk(seed: string, a: Account, code: unknown, now = Date.now()): boolean {
  const typed = String(code ?? '').replace(/\D/g, ''), slot = Math.floor(now / WINDOW);
  return [slot, slot - 1].map((s) => same(typed, codeAt(seed, a, s))).includes(true);
}

export function proofFor(seed: string, a: Account, now = Date.now()): string {
  const until = now + PROOF_MS;
  return `${until}.${mac(seed, 'proof', a, until).toString('base64url')}`;
}
export function proofOk(seed: string, a: Account, proof: unknown, now = Date.now()): boolean {
  const [until, sig, more] = String(proof ?? '').split('.');
  return /^\d{13}$/.test(until) && !!sig && more === undefined && Number(until) > now && same(sig, mac(seed, 'proof', a, Number(until)).toString('base64url'));
}

export function codeEmail(code: string): { subject: string; text: string; html: string } {
  const why = 'Type it on the page where you’re setting up Northbound. It works for 15 minutes.';
  const not = 'Didn’t ask for this? You can ignore this email.';
  const p = (s: string) => `<p style="margin:0 0 16px">${s}</p>`;
  return {
    subject: `${code} is your Northbound code`,
    text: ['Here is your Northbound code:', '', `    ${code}`, '', why, '', not, '', 'Northbound Studio'].join('\n'),
    html: `<div style="font:16px/1.6 -apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#1F2228;max-width:520px">${p('Here is your Northbound code:')}<p style="margin:0 0 16px;padding:14px 16px;border:1px solid #D5D9E0;border-radius:10px;font:600 28px/1.3 Menlo,Consolas,monospace;letter-spacing:6px">${code}</p>${p(why)}${p(not)}${p('Northbound Studio')}</div>`,
  };
}
