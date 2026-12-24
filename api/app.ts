/* api/app.ts — a customer's Northbound account: link the license key, sign in to the app, download the app.
 *
 *   POST {"action":"claim","token":"<Firebase ID token>","key":"NB-…"}     200 {"ok":true,"plan":{…}}
 *        straight after paying, claim and download take "paid":"cs_…" (the Stripe session) in place of "key"
 *   POST {"action":"signin","token":…,"device":"<the Mac's random id>"}   200 {"license":…,"sig":…,"plan":{…}}
 *        the same signed answer as api/license.ts, so the app saves it and re-checks it the way it always has
 *   POST {"action":"download","token":…,"key":"NB-…" (only right after claim)}   200 {"url":…,"version":…,"name":…}
 *   Errors: {"error":"<for the customer>","code":"signed_out|unknown_key|key_taken|no_plan|unknown_payment|not_yet|plan_off|not_ready|…"}
 *
 * Passwords never come here (see lib/account.ts). Nothing here changes what a key unlocks. Logs carry no key,
 * token, email or user id.
 *
 * Env: NB_LICENSE_SIGNING_KEY, STRIPE_SECRET_KEY; NB_APP_GITHUB_TOKEN (read-only, that one repo) for download.
 */
import { AccountError, appDownload, claim, paidCustomer, planFor, planOf, verifyIdToken } from '../lib/account.js';
import { KEY_RE, normaliseKey, signLicense, type Payload } from '../lib/license.js';
import { clientIp, overLimit, usesIn } from '../lib/guard.js';

const TEN_MIN = 600_000;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const fail = (code: string, error: string, status: number) => json({ error, code }, status);
const planView = (p: Payload) => ({ status: p.status, business: p.business, apps: p.apps, ...(p.reason ? { reason: p.reason } : {}) });

export async function POST(request: Request): Promise<Response> {
  const seed = process.env.NB_LICENSE_SIGNING_KEY;
  if (!seed || !process.env.STRIPE_SECRET_KEY) {
    console.error('[app] NB_LICENSE_SIGNING_KEY or STRIPE_SECRET_KEY is not set');
    return fail('not_set_up', 'Northbound accounts aren’t set up yet.', 503);
  }
  let body: { action?: unknown; token?: unknown; key?: unknown; device?: unknown; paid?: unknown };
  try { body = await request.json(); } catch { return fail('bad_request', 'Send JSON.', 400); }
  const action = String(body?.action ?? '');
  if (!['claim', 'signin', 'download'].includes(action)) return fail('bad_request', 'Unknown action.', 400);

  /* As in api/license.ts: a person needs a handful of calls, and ten wrong keys in ten minutes is someone guessing. */
  const ip = clientIp(request);
  if (usesIn('license:miss', ip, TEN_MIN) >= 10 || overLimit('app:ip', ip, 40, TEN_MIN)) {
    console.warn('[app] rate limited', { action });
    return fail('slow_down', 'Too many tries from this network. Please wait a few minutes.', 429);
  }
  try {
    const account = await verifyIdToken(body.token);
    if (overLimit('app:uid', account.uid, 40, TEN_MIN)) return fail('slow_down', 'Too many tries. Please wait a few minutes.', 429);
    const key = normaliseKey(body.key);
    const hasKey = KEY_RE.test(key);
    const payer = body.paid !== undefined && action !== 'signin' ? await paidCustomer(body.paid) : undefined;

    if (action === 'claim') {
      if (!payer && !hasKey) return fail('bad_key', 'License keys look like NB-XXXXX-XXXXX-XXXXX-XXXXX.', 400);
      const plan = await planOf(await (payer ? claim(account, payer.metadata.nb_license, payer) : claim(account, key)));
      console.log('[app] claimed', { status: plan.status });
      return json({ ok: true, plan: planView(plan) });
    }

    const device = action === 'signin' && typeof body.device === 'string' ? body.device.slice(0, 40) : '';
    const mine = await planFor(account, { customer: payer, key: action === 'download' && hasKey ? key : undefined, device });
    if (!mine) return fail('no_plan', 'There’s no Northbound plan on this account yet. Add your license key at northbound-dev.com/get first.', 404);
    const { payload } = mine;

    if (action === 'signin') {
      console.log('[app] signed in', { status: payload.status });
      return json({ ...signLicense(payload, seed), plan: planView(payload) });
    }

    if (payload.status !== 'active' && payload.status !== 'past_due') {
      return fail('plan_off', payload.reason || 'Your Northbound plan isn’t active, so the download is off. Renew it to turn it back on.', 403);
    }
    const github = process.env.NB_APP_GITHUB_TOKEN;
    const file = github ? await appDownload(github) : null;
    if (!file) return fail('not_ready', 'Your account is ready. The app download isn’t open yet: Colin will send you the app and help you set it up.', 503);
    console.log('[app] download', { version: file.version });
    return json(file);
  } catch (e) {
    if (e instanceof AccountError) {
      if (e.code === 'unknown_key' || e.code === 'unknown_payment') overLimit('license:miss', ip, 1_000, TEN_MIN);
      return fail(e.code, e.message, e.status);
    }
    console.error(`[app] ${action} failed`, e instanceof Error ? e.message : 'error');
    return fail('try_again', 'Something went wrong on our side. Please try again in a minute.', 502);
  }
}

export function GET(): Response {
  return fail('bad_request', 'POST only.', 405);
}
