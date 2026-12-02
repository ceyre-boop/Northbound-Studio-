/* api/gift-chat.ts — the preview responder behind a gift link (gift.html).
 *
 *   POST { t, op: 'open' }               -> what the page shows: the business, what the AI learned, starter questions
 *   POST { t, messages: [{role, content}] } -> { reply }: the responder's next message
 *
 * The token `t` is the sealed profile (lib/gift.ts). Nothing is stored: the page holds the conversation and sends it
 * back each time. Every reply is one Haiku call on the API credits through lib/ai.ts, so each link, each visitor and
 * the whole route are capped here, and lib/ai.ts caps the size of every call.
 *
 * Env: NB_GIFT_SECRET, NB_ANTHROPIC_API_KEY.
 */
import { clientIp, overLimit } from '../lib/guard.js';
import { ask, type Turn } from '../lib/ai.js';
import { greeting, open, responderSystem } from '../lib/gift.js';

const MIN = 60_000, DAY = 24 * 60 * MIN;
const MAX_TURNS = 24, MAX_CHARS = 600;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.NB_GIFT_SECRET;
  if (!secret) return json({ ok: false, error: "The preview isn't switched on yet." }, 503);
  if (Number(request.headers.get('content-length') ?? 0) > 40_000) return json({ ok: false, error: 'That message is too long.' }, 413);
  let body: { t?: unknown; op?: unknown; messages?: unknown };
  try { body = await request.json(); } catch { return json({ ok: false, error: 'Bad request.' }, 400); }

  const ip = clientIp(request);
  if (overLimit('giftchat:ip', ip, 60, 10 * MIN)) return json({ ok: false, error: "That's a lot of messages in a short time. Give it a few minutes." }, 429);

  const opened = open(typeof body.t === 'string' ? body.t : '', secret);
  if (!opened.ok) {
    return json({ ok: false, expired: opened.why === 'expired', error: opened.why === 'expired' ? 'This preview link has expired. Ask us for a fresh one at hello@northbound-dev.com.' : "This preview link isn't valid. Open the link from your email again." }, opened.why === 'expired' ? 410 : 404);
  }
  const p = opened.profile;

  if (body.op === 'open') {
    return json({ ok: true, business: { name: p.name, kind: p.kind, host: p.host, summary: p.summary, services: p.services, location: p.location, hours: p.hours, phone: p.phone, booking: p.booking, facts: p.facts }, questions: p.questions, greeting: greeting(p) });
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_TURNS) {
    return json({ ok: false, error: body.messages && (body.messages as unknown[]).length > MAX_TURNS ? "This preview conversation has reached its length limit. Reload the page to start a new one." : 'Bad request.' }, 400);
  }
  const turns: Turn[] = [];
  for (const m of body.messages as { role?: unknown; content?: unknown }[]) {
    if ((m?.role !== 'user' && m?.role !== 'assistant') || typeof m.content !== 'string') return json({ ok: false, error: 'Bad request.' }, 400);
    const content = m.content.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ').trim().slice(0, m.role === 'user' ? MAX_CHARS : 1500);
    if (content) turns.push({ role: m.role, content });
  }
  if (!turns.length || turns[turns.length - 1].role !== 'user') return json({ ok: false, error: 'Bad request.' }, 400);

  /* Per link: a real trial is a few dozen messages. Past that the link rests until tomorrow. */
  if (overLimit('giftchat:link10', opened.id, 20, 10 * MIN) || overLimit('giftchat:linkday', opened.id, 120, DAY)) {
    return json({ ok: false, error: "This preview has answered a lot of messages. It'll be ready again later today." }, 429);
  }

  const answer = await ask({ task: 'gift-chat', system: responderSystem(p), messages: turns });
  if (!answer.ok) {
    console.error('[gift-chat] no reply', answer.reason, answer.detail, { link: opened.id });
    const words = answer.reason === 'refused' ? "I can't help with that one. Is there something about the clinic I can answer?" : '';
    if (words) return json({ ok: true, reply: words });
    return json({ ok: false, error: answer.reason === 'over-budget' ? 'The preview is resting for today. Try again tomorrow.' : "The preview couldn't answer just now. Try again in a moment." }, 503);
  }
  return json({ ok: true, reply: answer.text.slice(0, 1500) });
}
