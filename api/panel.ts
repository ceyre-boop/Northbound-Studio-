/* api/panel.ts — the online copy of the control panel on the owner's Mac, for the locked page /panel.
 *
 *   POST {"token":"<Firebase ID token>","action":"read"}                        200 {state, seen_at}
 *   POST {"token":…,"action":"tap","tap":"on|off|group_on|group_off","target":"<id or group>"}   200 {"id":7}
 *   POST {"token":…,"action":"tap","tap":"kill|restore"}                        200 {"id":8}
 *   POST {"token":…,"action":"result","id":7}                                   200 {"done":true,"ok":true}
 *
 * The Mac picks a press up within about 10 seconds and only does what its own panel can do. Env: NB_OWNER_EMAILS, NB_PANEL_KEY.
 */
import { AccountError } from '../lib/account.js';
import { clientIp, overLimit } from '../lib/guard.js';
import { verifyOwner } from '../lib/owner.js';

const DB = 'https://kvnvopieewlozpzriggu.supabase.co', DB_PUBLIC = 'sb_publishable_ulxY26MDDxbCdDFmaJRDOA_ghf31Tdq';
const SWITCH = ['on', 'off', 'group_on', 'group_off'], ALL = ['kill', 'restore'];
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

async function panel(op: 'read' | 'tap' | 'result', arg: Record<string, unknown> = {}): Promise<unknown> {
  const r = await fetch(`${DB}/rest/v1/rpc/nb_panel`, {
    method: 'POST', headers: { apikey: DB_PUBLIC, 'content-type': 'application/json' },
    body: JSON.stringify({ k: process.env.NB_PANEL_KEY, op, arg }), signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`the panel's database answered ${r.status}`);
  return r.json();
}

export async function POST(request: Request): Promise<Response> {
  if (overLimit('panel:ip', clientIp(request), 600, 600_000)) return json({ error: 'Too many tries. Please wait a few minutes.' }, 429);
  let b: Record<string, unknown>;
  try { b = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  try {
    await verifyOwner(b?.token);
    if (!process.env.NB_PANEL_KEY) return json({ error: 'The panel isn’t set up here yet.' }, 503);
    if (b.action === 'read') return json(await panel('read'));
    if (b.action === 'tap' && typeof b.tap === 'string') {
      if (ALL.includes(b.tap)) return json(await panel('tap', { action: b.tap }));
      if (SWITCH.includes(b.tap) && typeof b.target === 'string' && b.target && b.target.length <= 200) return json(await panel('tap', { action: b.tap, target: b.target }));
    }
    if (b.action === 'result' && Number.isSafeInteger(b.id)) return json(await panel('result', { id: b.id }));
    return json({ error: 'Unknown action.' }, 400);
  } catch (e) {
    if (e instanceof AccountError) return json({ error: e.message, code: e.code }, e.status);
    console.error('[panel] failed', e instanceof Error ? e.message : 'error');
    return json({ error: 'Something went wrong on our side. Please try again in a minute.' }, 502);
  }
}

export function GET(): Response { return json({ error: 'POST only.' }, 405); }
