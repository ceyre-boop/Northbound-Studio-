/* api/clients.ts — the owner's client tracker, for the locked page /clients. Everyone else gets "This page is private."
 *
 *   POST {"token":"<Firebase ID token>","action":"list"}                               200 {clients, services, changed_at, seen_at}
 *   POST {"token":…,"action":"tap","key":"<business>","tap":"yes|unyes|down|back|sent|unsent"}      200 {"id":7}   (the Mac does it)
 *   POST {"token":…,"action":"tap","key":"<business>","tap":"send:<16 hex>"}             200 {"id":8}   his Send on a first email: the
 *        16 characters are the fingerprint of the email the page showed him, and the Mac refuses to send anything else
 *   POST {"token":…,"action":"tap","key":"repeat:R1","tap":"run|pause|resume"}          200 {"id":9}   one of Buddy's repeat jobs
 *   POST {"token":…,"action":"tap","key":"file:soul|file:personality","tap":"save:<16 hex>","text":"…"}   200 {"id":10}   Buddy's
 *        soul.md or personality.md; the 16 characters are the version the page had open, and the Mac never writes over a newer one
 *   POST {"token":…,"action":"result","id":7}                                          200 {"done":true,"ok":true}
 *   POST {"token":…,"action":"samples"}                200 {"ok":true} + a 12-hour cookie that opens /samples
 *   POST {"action":"leave"}                            200 {"ok":true}, that cookie removed (sign out)
 *
 * The answers hold clients' details: never cached, and logs carry none of it. Env: NB_OWNER_EMAILS, NB_TRACKER_KEY, NB_SAMPLES_KEY.
 */
import { AccountError } from '../lib/account.js';
import { clientIp, overLimit } from '../lib/guard.js';
import { NO_SAMPLES, samplesCookie, tracker, verifyOwner } from '../lib/owner.js';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const withCookie = (cookie: string) => { const r = json({ ok: true }); r.headers.set('set-cookie', cookie); return r; };
const TAPS = ['yes', 'unyes', 'down', 'back', 'sent', 'unsent'], SEND = /^send:[0-9a-f]{16}$/, TICK = /^(approve:[a-z0-9-]{1,40}:[0-9a-f]{16}|unapprove:[a-z0-9-]{1,40})$/, REPEAT = /^repeat:R\d{1,4}$/, REPEAT_TAPS = ['run', 'pause', 'resume'], FILE = /^file:(soul|personality)$/, SAVE = /^save:[0-9a-f]{16}$/, FILE_MAX = 20_000;

export async function POST(request: Request): Promise<Response> {
  if (overLimit('clients:ip', clientIp(request), 300, 600_000)) return json({ error: 'Too many tries. Please wait a few minutes.' }, 429);
  let b: Record<string, unknown>;
  try { b = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  if (b?.action === 'leave') return withCookie(NO_SAMPLES);
  try {
    await verifyOwner(b?.token);
    if (b.action === 'samples') return process.env.NB_SAMPLES_KEY ? withCookie(samplesCookie()) : json({ error: 'The samples aren’t set up here yet.' }, 503);
    if (!process.env.NB_TRACKER_KEY) return json({ error: 'The tracker isn’t set up here yet.' }, 503);
    if (b.action === 'list') return json(await tracker('read'));
    if (b.action === 'tap' && typeof b.key === 'string' && FILE.test(b.key)) {
      if (typeof b.tap !== 'string' || !SAVE.test(b.tap) || typeof b.text !== 'string' || !b.text.trim()) return json({ error: 'There is nothing to save.' }, 400);
      if (b.text.length > FILE_MAX) return json({ error: `That is too long: ${b.text.length} characters, and ${FILE_MAX} is the most.` }, 400);
      return json(await tracker('tap', { key: b.key, action: b.tap, text: b.text }));
    }
    if (b.action === 'tap' && typeof b.key === 'string' && b.key && b.key.length <= 200 && typeof b.tap === 'string' && (REPEAT.test(b.key) ? REPEAT_TAPS.includes(b.tap) : TAPS.includes(b.tap) || SEND.test(b.tap) || TICK.test(b.tap))) return json(await tracker('tap', { key: b.key, action: b.tap }));
    if (b.action === 'result' && Number.isSafeInteger(b.id)) return json(await tracker('result', { id: b.id }));
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    if (e instanceof AccountError) return json({ error: e.message, code: e.code }, e.status);
    console.error('[clients] failed', e instanceof Error ? e.message : 'error');
    return json({ error: 'Something went wrong on our side. Please try again in a minute.' }, 502);
  }
}

export function GET(): Response { return json({ error: 'POST only.' }, 405); }
