/* api/gift.ts — the free gift. A clinic gives its name, its website and a work email; within a minute it gets an
 * email with a private link to a working AI lead-responder trained on its own website.
 *
 *   1. read their website                      lib/gift.ts readSite   (their own public pages, nothing else)
 *   2. one Haiku call builds a short profile   lib/gift.ts buildProfile, through lib/ai.ts (the API credits)
 *   3. the profile is sealed into a link       /gift?t=<token>: the preview page, served by gift.html + api/gift-chat.ts
 *   4. the link is emailed                     lib/mail.ts
 *
 * THE ONE RULE: the visitor is told "check your email" only when Resend accepted the email. Every other ending says
 * what really happened:
 *   sent       the email went (Resend returned an id)
 *   preparing  the responder was built but the email did not go to them; the studio has the link and sends it by hand
 *   and an error when nothing useful happened, with the reason in plain words.
 *
 * TEST MODE is the default. Until NB_GIFT_LIVE=1 is set, the only addresses this route will email are the ones
 * listed in NB_GIFT_TEST_TO, so a preview deployment can't write to a real business. Anyone else gets the honest
 * "preparing" ending (and only if the studio inbox really was told).
 *
 * Abuse: this emails an address a stranger typed, from a verified domain. So the email carries fixed words, the
 * link, and the website's hostname, and nothing else they typed; one gift a day per address and per website; the
 * form limits per IP; the honeypot; and lib/ai.ts caps the model calls.
 *
 * Env: NB_ANTHROPIC_API_KEY, NB_GIFT_SECRET, RESEND_API_KEY, QUOTE_TO (studio inbox), QUOTE_FROM (optional),
 *      NB_GIFT_LIVE=1 (send to anyone), NB_GIFT_TEST_TO (comma-separated addresses test mode may email).
 */
import { clientIp, formLimited, overLimit, usesIn } from '../lib/guard.js';
import { aiReady } from '../lib/ai.js';
import { buildProfile, normalizeUrl, readSite, seal, TOKEN_DAYS, type SiteProblem } from '../lib/gift.js';
import { mailFrom, send } from '../lib/mail.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVISIBLE = /[\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\uFEFF]/gu;
const DAY = 24 * 60 * 60_000;
const HELLO = 'hello@northbound-dev.com';

type State = 'sent' | 'preparing';

const SITE_WORDS: Record<SiteProblem, string> = {
  'bad-url': "That doesn't look like a website address. Try it like yourclinic.com.",
  blocked: "We can't read that address. Use your clinic's public website, like yourclinic.com.",
  unreachable: "We couldn't open that website just now. Check the address and try again.",
  'not-html': "That address isn't a web page we can read. Use your clinic's home page.",
  empty: "We opened your website but couldn't find enough words on it to learn from. Email us and we'll set yours up by hand.",
};

const wantsJson = (r: Request) => (r.headers.get('accept') ?? '').includes('application/json');

function page(title: string, lines: string[], status: number): Response {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Northbound Studio</title><meta name="robots" content="noindex">
<style>body{margin:0;padding:48px 20px;background:#1F2228;color:#ECEEF2;font:18px/1.5 system-ui,-apple-system,sans-serif}main{max-width:34rem;margin:0 auto}a{color:#9DBAF7}</style></head>
<body><main><h1>${esc(title)}</h1>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}<p><a href="/">Back to Northbound</a></p></main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

const MESSAGES: Record<State, { title: string; line: string }> = {
  sent: { title: "Check your email, it's on the way.", line: 'We sent the link to your AI lead-responder. It usually lands within a minute; look in spam or promotions if you don\'t see it.' },
  preparing: { title: "We're preparing it.", line: "Your AI lead-responder is built, and we're sending the link by hand. It arrives within one business day." },
};

function finished(request: Request, state: State): Response {
  const m = MESSAGES[state];
  return wantsJson(request) ? Response.json({ ok: true, state, title: m.title, message: m.line }) : page(m.title, [m.line], 200);
}

function failed(request: Request, status: number, message: string): Response {
  return wantsJson(request) ? Response.json({ ok: false, error: message }, { status }) : page("That didn't go through.", [message, `Or email ${HELLO} and we'll set it up for you.`], status);
}

const origin = (request: Request): string => {
  const u = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? u.host;
  return `${/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http' : 'https'}://${host}`;
};

const testList = (): string[] => (process.env.NB_GIFT_TEST_TO ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** The email to the clinic. Fixed words, the link, and their website's hostname: nothing else a stranger typed. */
function giftEmail(host: string, link: string): { subject: string; text: string } {
  return {
    subject: 'Your free AI lead-responder is ready',
    text: [
      'Hi,',
      '',
      `Your AI lead-responder is ready. We trained it on ${host}, and it answers new inquiries the way your front desk would.`,
      '',
      'Open it and ask it anything a new client would:',
      link,
      '',
      `The link is private to you and works for ${TOKEN_DAYS} days. It is a preview: it isn't connected to your phone, forms or inbox, and it only knows what your website says.`,
      '',
      "If it gets something wrong about your business, reply and tell us. If you'd like it answering your real inquiries, reply to this email and we'll set it up and run it for you.",
      '',
      "You're getting this because someone asked for it at northbound-dev.com with this address. If that wasn't you, ignore it and nothing else will be sent.",
      '',
      'Northbound Studio',
      'Grand Ledge, Michigan',
    ].join('\n'),
  };
}

export async function POST(request: Request): Promise<Response> {
  const started = Date.now();
  let form: FormData;
  try { form = await request.formData(); } catch { return failed(request, 400, 'The form arrived empty.'); }

  if (formLimited(request, 'gift')) {
    console.warn('[gift] rate limited', { ip: clientIp(request) });
    return failed(request, 429, "That's a lot of requests in a short time. Please try again later.");
  }

  const get = (k: string, max: number) => { const v = form.get(k); return typeof v === 'string' ? v.replace(INVISIBLE, '').trim().slice(0, max) : ''; };
  const trap = get('nb_hp_7', 200);
  const business = get('business', 160), website = get('website', 300), email = get('email', 200).toLowerCase();
  if (trap) {
    // A bot filled the hidden field. Answer like the hand-sent ending and do nothing: no fetch, no AI call, no email.
    console.warn('[gift] honeypot hit; nothing done', { email });
    return finished(request, 'preparing');
  }
  if (!business) return failed(request, 422, 'Please tell us the name of your business.');
  if (!normalizeUrl(website)) return failed(request, 422, SITE_WORDS['bad-url']);
  if (!EMAIL_RE.test(email)) return failed(request, 422, 'Please check your email address.');

  const secret = process.env.NB_GIFT_SECRET, key = process.env.RESEND_API_KEY, studio = process.env.QUOTE_TO;
  if (!secret || !aiReady()) {
    console.error('[gift] not set up', { secret: !!secret, ai: aiReady() });
    return failed(request, 503, "The free AI isn't switched on yet.");
  }

  /* One a day per address, two per website. Checked here, counted only once a responder was really built, so a
     mistyped address doesn't use up the day. */
  const host0 = normalizeUrl(website)!.hostname.replace(/^www\./, '');
  if (usesIn('gift:to', email, DAY) >= 1 || usesIn('gift:site', host0, DAY) >= 2) {
    return failed(request, 429, 'We already made one for this business today. Check your inbox (and spam) for the link.');
  }

  const site = await readSite(website);
  if (!site.ok) {
    console.warn('[gift] site not read', { why: site.why, host: host0 });
    return failed(request, site.why === 'unreachable' ? 502 : 422, SITE_WORDS[site.why]);
  }
  const built = await buildProfile(business, site.host, site.text);
  if (!built.ok) {
    console.error('[gift] profile failed', built.why.reason, built.why.detail);
    return failed(request, 502, "We read your website but couldn't finish building your AI just now. Please try again in a minute.");
  }
  overLimit('gift:to', email, 1, DAY); overLimit('gift:site', host0, 2, DAY);
  const link = `${origin(request)}/gift?t=${seal(built.profile, secret)}`;
  const seconds = () => Math.round((Date.now() - started) / 100) / 10;

  const live = process.env.NB_GIFT_LIVE === '1';
  const mayEmail = live || testList().includes(email);
  let sentId = '', sendError = '';
  if (key && mayEmail) {
    const mail = giftEmail(site.host, link);
    const r = await send(key, { from: mailFrom(), to: [email], ...(studio ? { reply_to: studio } : {}), subject: mail.subject, text: mail.text });
    if (r.ok) sentId = r.id; else sendError = r.error;
  }

  /* The studio's copy: the lead, and the link, so a gift that didn't send can be sent by hand. Buddy reads this inbox. */
  let studioTold = false;
  if (key && studio) {
    const p = built.profile;
    const r = await send(key, {
      from: mailFrom(), to: [studio], reply_to: email,
      subject: `Free AI gift: ${business} (${site.host})${sentId ? '' : ' — NOT SENT, send by hand'}`.slice(0, 180),
      text: [
        sentId ? 'The link was emailed to them.' : `The link was NOT emailed to them (${!mayEmail ? 'test mode: this address is not on the test list' : sendError || 'no email key'}). Send it by hand.`,
        '',
        `Business: ${business}`, `Website:  ${site.host} (${site.pages} page${site.pages === 1 ? '' : 's'} read)`, `Email:    ${email}`,
        `What it is: ${p.kind || 'not stated'}`, `Services found: ${p.services.length}`, `Built in: ${seconds()} s`,
        '', 'Their private link:', link,
      ].join('\n'),
    });
    studioTold = r.ok;
    if (!r.ok) console.error('[gift] studio copy failed', r.error);
  }

  if (sentId) {
    console.log('[gift] sent', { host: site.host, seconds: seconds(), email: sentId, studioTold });
    return finished(request, 'sent');
  }
  if (studioTold) {
    console.warn('[gift] built, not emailed to them; studio has the link', { host: site.host, live, mayEmail, sendError });
    return finished(request, 'preparing');
  }
  console.error('[gift] built, but nobody could be emailed', { host: site.host, live, mayEmail, key: !!key, studio: !!studio, sendError });
  return failed(request, 502, !mayEmail
    ? "This is a test copy of the site, so it can't email you. Nothing was sent."
    : "We built your AI but couldn't send the email. Please try again in a minute.");
}
