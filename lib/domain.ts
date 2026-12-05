/* lib/domain.ts — domain names for the free-site offer.
 *
 * data/domain-price.json is the one place a domain price comes from (the
 * registrar's 1-year price per tld, plus the RDAP server used to ask whether
 * a name is taken). Read fresh on every call, the same way lib/price.ts reads
 * data/price.json. Nothing here carries an amount of its own.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Tld = { cents: number; renewal_cents: number; rdap: string };
export type DomainTable = { checked: string; source: string; years: number; tlds: Record<string, Tld> };
export type Availability = 'available' | 'taken' | 'unknown';

declare const __dirname: string | undefined;

function paths(): string[] {
  const out = [join(process.cwd(), 'data', 'domain-price.json')];
  if (typeof __dirname === 'string') out.push(join(__dirname, '..', 'data', 'domain-price.json'));
  return out;
}

export function validateTable(raw: unknown): DomainTable {
  const c = raw as Partial<DomainTable> | null;
  const tlds = c?.tlds;
  const ok =
    !!c && typeof c === 'object' &&
    typeof c.checked === 'string' && typeof c.source === 'string' &&
    Number.isInteger(c.years) &&
    !!tlds && typeof tlds === 'object' && Object.keys(tlds).length > 0 &&
    Object.entries(tlds).every(([name, t]) =>
      /^[a-z]{2,24}$/.test(name) && !!t &&
      Number.isInteger(t.cents) && t.cents >= 1 && t.cents <= 9999 &&
      Number.isInteger(t.renewal_cents) &&
      typeof t.rdap === 'string' && t.rdap.startsWith('https://') && t.rdap.endsWith('/'));
  if (!ok) throw new Error('data/domain-price.json is missing a field or holds a value out of range');
  return c as DomainTable;
}

/** Throws if the file is missing or wrong: never charge for a domain on a guess. */
export function domainTable(): DomainTable {
  let last: unknown = null;
  for (const path of paths()) {
    try {
      return validateTable(JSON.parse(readFileSync(path, 'utf8')));
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error('data/domain-price.json could not be read');
}

export type Parsed = { ok: true; label: string; tld: string | null } | { ok: false };

function cleanLabel(s: string): string {
  return s.replace(/&/g, '').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
}

/** "Rivera Roofing & Sons", "https://www.Example.com/path" -> a label and a tld (or null). */
export function parseDomain(input: string): Parsed {
  let s = String(input ?? '').toLowerCase().trim();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0] ?? '';
  s = s.replace(/^www\./, '');
  let tld: string | null = null;
  const dot = s.lastIndexOf('.');
  if (dot !== -1) {
    const t = s.slice(dot + 1).replace(/[^a-z0-9]/g, '');
    if (t) tld = t;
    s = s.slice(0, dot);
  }
  const label = cleanLabel(s.replace(/\./g, ''));
  if (label.length < 1 || label.length > 63) return { ok: false };
  return { ok: true, label, tld };
}

/** A full hostname the customer already owns (any tld), or null. */
export function ownedHostname(input: string): string | null {
  const s = String(input ?? '').toLowerCase().trim().replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split(/[/?#:]/)[0]?.replace(/^www\./, '') ?? '';
  const parts = s.split('.');
  if (parts.length < 2 || s.length > 253) return null;
  const ok = parts.every((p) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(p)) && /^[a-z]{2,24}$/.test(parts[parts.length - 1]);
  return ok ? s : null;
}

export async function checkDomain(domain: string, fetchImpl: typeof fetch = fetch): Promise<Availability> {
  const tld = domain.slice(domain.lastIndexOf('.') + 1);
  let rdap: string;
  try {
    const t = domainTable().tlds[tld];
    if (!t) return 'unknown';
    rdap = t.rdap;
  } catch {
    return 'unknown';
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const res = await fetchImpl(`${rdap}domain/${domain}`, { signal: ctl.signal, headers: { accept: 'application/rdap+json' } });
    if (res.status === 404) return 'available';
    if (res.status === 200) return 'taken';
    return 'unknown';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

export function candidates(label: string): string[] {
  const names = [`${label}.com`, `${label}.net`, `${label}.org`, `get${label}.com`];
  if (!label.startsWith('the')) names.push(`the${label}.com`);
  return names.filter((d) => d.slice(0, d.lastIndexOf('.')).length <= 63);
}
