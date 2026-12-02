/* lib/mail.ts — the one place this site sends an email (Resend's REST API, no dependency).
 *
 * api/quote.ts and api/gift.ts both send through here, so "did it send" has one answer: `ok` is true only when
 * Resend accepted the message and returned its id. Nothing in the site may tell a visitor an email is on its way
 * on any other evidence.
 *
 * Sent from northbound-dev.com, which is verified in Resend (DKIM + SPF). Env: RESEND_API_KEY, and QUOTE_FROM to
 * override the from line ("Name <address>" on a Resend-verified domain).
 */
export const RESEND_URL = 'https://api.resend.com/emails';
export const FALLBACK_FROM = 'Northbound Studio <quotes@northbound-dev.com>';

export type Sent = { ok: true; id: string } | { ok: false; error: string };

export const mailFrom = (): string => process.env.QUOTE_FROM || FALLBACK_FROM;

export async function send(key: string, email: Record<string, unknown>): Promise<Sent> {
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
