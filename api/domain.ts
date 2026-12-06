/* api/domain.ts — "is this domain free, and what does it cost?"
 *
 * POST {"q": "..."} (JSON or form). Answers with the name asked for first,
 * then a few close alternatives, each checked against the registry (RDAP) and
 * priced from data/domain-price.json. Nothing is charged or sent here.
 */
import { candidates, checkDomain, domainTable, parseDomain } from '../lib/domain.js';
import { clientIp, overLimit } from '../lib/guard.js';

const MIN = 60_000;

export async function POST(request: Request): Promise<Response> {
  if (overLimit('domain:10m', clientIp(request), 30, 10 * MIN)) {
    return Response.json({ ok: false, error: "That's a lot of searches in a short time. Please try again in a few minutes." }, { status: 429 });
  }

  let q = '';
  try {
    if ((request.headers.get('content-type') ?? '').includes('application/json')) {
      const body = (await request.json()) as { q?: unknown };
      q = typeof body?.q === 'string' ? body.q : '';
    } else {
      const v = (await request.formData()).get('q');
      q = typeof v === 'string' ? v : '';
    }
  } catch {
    q = '';
  }
  q = q.slice(0, 200);

  const parsed = parseDomain(q);
  if (!parsed.ok) {
    return Response.json({ ok: false, error: 'Please type a name for your website, like your business name.' }, { status: 422 });
  }

  let table;
  try {
    table = domainTable();
  } catch (err) {
    console.error('[domain] price table unreadable', err instanceof Error ? err.message : err);
    return Response.json({ ok: false, error: 'Domain search is not ready right now.' }, { status: 503 });
  }

  const { label, tld } = parsed;
  const supported = tld !== null && tld in table.tlds;
  let list = candidates(label);
  let note: string | undefined;
  if (supported) {
    const first = `${label}.${tld}`;
    list = [first, ...list.filter((d) => d !== first)];
  } else if (tld !== null) {
    note = 'We register .com, .net and .org.';
  }

  const results = await Promise.all(list.map(async (domain) => {
    const status = await checkDomain(domain);
    const cents = table.tlds[domain.slice(domain.lastIndexOf('.') + 1)].cents;
    return { domain, available: status === 'available' ? true : status === 'taken' ? false : null, cents };
  }));

  return Response.json(note ? { ok: true, label, note, results } : { ok: true, label, results });
}
