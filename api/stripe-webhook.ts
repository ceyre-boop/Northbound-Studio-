/* api/stripe-webhook.ts — where Stripe reports a completed payment.
 *
 * Checkout Sessions are created in api/checkout.ts, which redirects the
 * visitor to Stripe's hosted page. Nothing is emailed there: the order only
 * becomes real when Stripe tells us the deposit was paid, which is this
 * endpoint. It verifies the Stripe-Signature header with
 * STRIPE_WEBHOOK_SECRET (WebCrypto HMAC-SHA256, no SDK — the project ships
 * with no install step), and on checkout.session.completed sends the two
 * Resend emails: the studio notification (the order, marked PAID) and the
 * customer confirmation (the deposit is paid, the build starts). Anything
 * else — wrong signature, unknown event, email failure — is logged and
 * answered honestly, so Stripe retries what it should and ignores the rest.
 *
 * Register the endpoint in the Stripe dashboard (or via the API):
 *   https://northbound-dev.com/api/stripe-webhook
 *   events: checkout.session.completed
 *
 * AUTOMATIONS PLANS. A session whose metadata says nb_kind=automations is a
 * monthly plan bought through a payment link from api/license-admin.ts. It
 * gets its license key here instead (lib/license.ts issueFromCheckout): the
 * key is saved on the Stripe customer and subscription and emailed to them.
 *
 * PRICES. Nothing here knows a price. Every number in these emails comes from
 * the session's metadata, which api/checkout.ts filled from data/price.json
 * when the session was created. That is deliberate: the price can change on
 * a Monday, and a client who was quoted last week's price is confirmed at
 * last week's price.
 *
 * THE QUOTE LOG. A completed session is a "yes" for the pricing engine; the
 * [quote-log] line below records it against the week and setup price the
 * session was quoted at. See Plans/pricing-engine.md.
 *
 * Env: STRIPE_WEBHOOK_SECRET, RESEND_API_KEY, QUOTE_TO, QUOTE_FROM (optional).
 */

import { logQuote, money } from '../lib/price.js';
import { issueFromCheckout } from '../lib/license.js';

const PHONE = '470-573-8908';
const RESEND_URL = 'https://api.resend.com/emails';
const FALLBACK_FROM = 'Northbound Studio <quotes@northbound-dev.com>';

type Sent = { ok: true; id: string } | { ok: false; error: string };
type Meta = Record<string, string>;

async function send(key: string, email: Record<string, unknown>): Promise<Sent> {
  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(email),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (res.ok && data.id) return { ok: true, id: data.id };
    return { ok: false, error: `${res.status} ${data.message ?? 'no message'}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/* Stripe's signature: header "t=...,v1=...", signed payload "t.raw-body". */
async function validSignature(secret: string, header: string, payload: string): Promise<boolean> {
  const fields: Record<string, string> = {};
  for (const part of header.split(',')) {
    const i = part.indexOf('=');
    if (i !== -1) fields[part.slice(0, i)] = part.slice(i + 1);
  }
  const t = fields['t'] ?? '';
  const v1 = fields['v1'] ?? '';
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // no replays older than five minutes
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ v1.charCodeAt(i);
  return diff === 0;
}

/* Mirrors api/checkout.ts's pauseLines: the same "In their words" section,
   built from the metadata the Stripe path carried instead of an Order. */
function pauseLines(md: Meta): string[] {
  const items: [string, string | undefined][] = [
    ['Reasons they might not need us', md.nb_why_not],
    ['What it should bring them', md.nb_benefit],
    ['Why Northbound', md.nb_why_us],
  ];
  const present = items.filter((pair): pair is [string, string] => !!pair[1]);
  if (!present.length) return [];
  const lines = ['In their words:'];
  for (const [label, value] of present) {
    const [first, ...rest] = value.split('\n');
    lines.push(`  ${label}: ${first}`);
    for (const cont of rest) lines.push(`    ${cont}`);
  }
  return lines;
}

/* The free-site offer: the visitor paid only the domain's first-year cost. */
function freeSiteNotification(md: Meta, sessionId: string, paidCents: number): string {
  const domain = md.nb_domain ?? '';
  const expected = md.nb_due && String(paidCents) !== md.nb_due ? ` (we asked ${money(Number(md.nb_due))}: check Stripe before registering)` : '';
  const lines = [
    `Register ${domain} for 1 year.`,
    "Check the registrar's price first: a premium name can cost more than was paid.",
    '',
    `Name:      ${md.nb_name ?? ''}`,
    `Business:  ${md.nb_business ?? ''}`,
    `Phone:     ${md.nb_phone ?? ''}`,
    `Email:     ${md.nb_email ?? ''}`,
    '',
    'Order (PAID via Stripe): a free website, plus the domain at cost.',
    `  Domain: ${domain}`,
    `  Paid: ${money(paidCents)}${expected}`,
  ];
  if (md.nb_addon) lines.push('', `Automation they asked about: ${md.nb_addon} (to quote later, not charged)`);
  if (md.nb_answers) lines.push('', 'What they told us:', ...md.nb_answers.split('\n').map((l) => `  ${l}`));
  if (md.nb_spec) lines.push('', ...md.nb_spec.split(' | ').map((l) => `  ${l}`));
  lines.push('', `Stripe session: ${sessionId}`);
  return lines.join('\n');
}

function freeSiteConfirmation(md: Meta): string {
  const first = (md.nb_name ?? '').split(/\s+/)[0] || 'there';
  return [
    `Hi ${first},`,
    '',
    `Your domain, ${md.nb_domain ?? ''}, is paid for — thank you. Your website is free.`,
    '',
    "What happens next: we register your domain and start building your site. We'll be in touch by email.",
    '',
    `If it can't wait, call ${PHONE}.`,
    '',
    'Northbound Studio',
  ].join('\n');
}

function notification(md: Meta, sessionId: string): string {
  const lines = [
    `Name:      ${md.nb_name ?? ''}`,
    `Business:  ${md.nb_business ?? ''}`,
    `Phone:     ${md.nb_phone ?? ''}`,
    `Email:     ${md.nb_email ?? ''}`,
    '',
    'Order (PAID via Stripe):',
    `  ${md.nb_item ?? ''}`,
  ];
  if (md.nb_monthly) {
    for (const m of md.nb_monthly.split(' | ')) lines.push(`  ${m}`);
  }
  lines.push('', `Deposit paid: ${money(Number(md.nb_due ?? '0'))}`);
  const balance = Number(md.nb_balance ?? '0');
  if (balance) lines.push(`At launch: ${money(balance)} (the balance)`);
  if (md.nb_week) lines.push(`Price week: ${md.nb_week}`);
  if (md.nb_spec) lines.push('', 'What they told us:', ...md.nb_spec.split(' | ').map((l) => `  ${l}`));
  const pause = pauseLines(md);
  if (pause.length) lines.push('', ...pause);
  lines.push('', `Stripe session: ${sessionId}`);
  return lines.join('\n');
}

function confirmation(md: Meta): string {
  const first = (md.nb_name ?? '').split(/\s+/)[0] || 'there';
  const due = money(Number(md.nb_due ?? '0'));
  const balance = Number(md.nb_balance ?? '0');
  const lines = [
    `Hi ${first},`,
    '',
    `Your deposit of ${due} is paid — thank you. Your order:`,
    `  ${md.nb_item ?? ''}`,
  ];
  if (md.nb_monthly) {
    for (const m of md.nb_monthly.split(' | ')) lines.push(`  ${m}`);
  }
  if (balance) lines.push('', `The remaining ${money(balance)} is due at launch.`);
  lines.push(
    '',
    "What happens next: you'll get an email from us shortly asking for what we need to build your site: your details, your logo and your photos. The 7-day clock starts the moment we have all of it.",
    '',
    `If it can't wait, call ${PHONE}.`,
    '',
    'Northbound Studio',
  );
  return lines.join('\n');
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error('[stripe-webhook] STRIPE_WEBHOOK_SECRET is not set');
    return Response.json({ ok: false }, { status: 503 });
  }
  const payload = await request.text();
  const sig = request.headers.get('stripe-signature') ?? '';
  if (!(await validSignature(secret, sig, payload))) {
    console.error('[stripe-webhook] bad signature; ignored');
    return Response.json({ ok: false }, { status: 400 });
  }
  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  if (event.type !== 'checkout.session.completed') {
    return Response.json({ ok: true, ignored: event.type ?? 'unknown' });
  }
  const obj = (event.data?.object ?? {}) as Record<string, unknown>;
  const md = (obj.metadata ?? {}) as Meta;
  const sessionId = typeof obj.id === 'string' ? obj.id : '';
  /* An automations plan (a payment link from api/license-admin.ts `sell`): make the license key and email it.
     Website orders never carry nb_kind, so they go on exactly as before. */
  if (md.nb_kind === 'automations') {
    try {
      const r = await issueFromCheckout(obj);
      return Response.json({ ok: r.status === 200 }, { status: r.status });
    } catch (err) {
      console.error('[stripe-webhook] license key not made; Stripe will retry', err instanceof Error ? err.message : err, { session: sessionId });
      return Response.json({ ok: false }, { status: 502 });
    }
  }
  const paid = Number(obj.amount_total ?? 0);
  if (md.nb_due && String(paid) !== md.nb_due) {
    console.error('[stripe-webhook] amount mismatch', { expected: md.nb_due, paid, session: sessionId });
  }
  if (md.nb_week && md.nb_setup) {
    logQuote({ event: 'quote_paid', week: md.nb_week, setup: Number(md.nb_setup) / 100, session: sessionId, outcome: 'yes', business: md.nb_business });
  }

  const resendKey = process.env.RESEND_API_KEY;
  const to = process.env.QUOTE_TO;
  const from = process.env.QUOTE_FROM || FALLBACK_FROM;
  if (!resendKey || !to) {
    console.error('[stripe-webhook] RESEND_API_KEY or QUOTE_TO is not set; paid order not emailed', { session: sessionId, email: md.nb_email });
    return Response.json({ ok: false }, { status: 503 });
  }

  const free = md.nb_kind === 'free-site';
  const studio = await send(resendKey, {
    from,
    to: [to],
    reply_to: md.nb_email,
    subject: (free
      ? `Paid: domain ${md.nb_domain ?? ''} — ${md.nb_business ?? ''}`
      : `Paid order: ${md.nb_item ?? 'Northbound'} — ${md.nb_business ?? ''}`).slice(0, 180),
    text: free ? freeSiteNotification(md, sessionId, paid) : notification(md, sessionId),
  });
  if (!studio.ok) {
    /* Non-2xx makes Stripe retry the event; a retry after the emails went
       out could double-send, but a lost paid order is worse than a
       duplicate. */
    console.error('[stripe-webhook] studio notification failed; Stripe will retry', studio.error, { session: sessionId });
    return Response.json({ ok: false }, { status: 502 });
  }
  if (md.nb_email) {
    const customer = await send(resendKey, {
      from,
      to: [md.nb_email],
      reply_to: to,
      subject: free ? 'Your domain is paid — Northbound Studio' : 'Your deposit is paid — Northbound Studio',
      text: free ? freeSiteConfirmation(md) : confirmation(md),
    });
    if (customer.ok) {
      console.log('[stripe-webhook] paid order emailed', { notification: studio.id, confirmation: customer.id, session: sessionId });
    } else {
      console.error('[stripe-webhook] customer confirmation failed (studio was notified)', customer.error, { session: sessionId });
    }
  }
  return Response.json({ ok: true });
}
