/* tests/domain.unit.test.ts — domain parsing, RDAP checks and POST /api/domain. fetch is mocked. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { resetLimits } from '../lib/guard.ts';
import { candidates, checkDomain, domainTable, parseDomain, validateTable } from '../lib/domain.ts';
import { POST } from '../api/domain.ts';

const T = domainTable();
let rdap: (url: string) => Response | Promise<Response>;

function ask(q: unknown, ip = '1.1.1.1'): Request {
  return new Request('http://localhost/api/domain', { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify({ q }) });
}

beforeEach(() => {
  resetLimits();
  rdap = () => new Response('{}', { status: 404 });
  // @ts-expect-error — test double
  global.fetch = mock(async (url: string) => rdap(String(url)));
});

describe('parseDomain', () => {
  test('cleans a business name', () => {
    expect(parseDomain('Rivera Roofing & Sons')).toEqual({ ok: true, label: 'riveraroofingsons', tld: null });
  });
  test('strips scheme, www, path', () => {
    expect(parseDomain('https://www.Example.com/path?x=1')).toEqual({ ok: true, label: 'example', tld: 'com' });
  });
  test('collapses and trims hyphens', () => {
    expect(parseDomain('a--b')).toEqual({ ok: true, label: 'a-b', tld: null });
    expect(parseDomain('-x-')).toEqual({ ok: true, label: 'x', tld: null });
  });
  test('rejects empty and 64-char labels, accepts 63', () => {
    expect(parseDomain('!!!').ok).toBe(false);
    expect(parseDomain('a'.repeat(64)).ok).toBe(false);
    expect(parseDomain('a'.repeat(63)).ok).toBe(true);
  });
  test('keeps an unsupported tld', () => {
    expect(parseDomain('mybiz.io')).toEqual({ ok: true, label: 'mybiz', tld: 'io' });
  });
});

describe('candidates', () => {
  test('the five names', () => {
    expect(candidates('rivera')).toEqual(['rivera.com', 'rivera.net', 'rivera.org', 'getrivera.com', 'therivera.com']);
  });
  test('no "the" doubling', () => {
    expect(candidates('thebest')).not.toContain('thethebest.com');
  });
  test('drops names whose label is over 63', () => {
    expect(candidates('a'.repeat(62))).toEqual([`${'a'.repeat(62)}.com`, `${'a'.repeat(62)}.net`, `${'a'.repeat(62)}.org`]);
  });
});

describe('checkDomain', () => {
  const fake = (f: () => Promise<Response>) => f as unknown as typeof fetch;
  test('404 available, 200 taken, 500 unknown', async () => {
    expect(await checkDomain('x.com', fake(async () => new Response('', { status: 404 })))).toBe('available');
    expect(await checkDomain('x.com', fake(async () => new Response('{}', { status: 200 })))).toBe('taken');
    expect(await checkDomain('x.com', fake(async () => new Response('', { status: 500 })))).toBe('unknown');
  });
  test('network error and timeout are unknown', async () => {
    expect(await checkDomain('x.com', fake(async () => { throw new Error('down'); }))).toBe('unknown');
    const hang = ((_u: string, init: { signal: AbortSignal }) => new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch;
    expect(await checkDomain('x.com', hang)).toBe('unknown');
  }, 8000);
  test('asks the right registry', async () => {
    const seen: string[] = [];
    await checkDomain('x.org', fake(async (...a: unknown[]) => { seen.push(String(a[0])); return new Response('', { status: 404 }); }));
    expect(seen[0]).toBe(`${T.tlds.org.rdap}domain/x.org`);
  });
});

describe('table validation', () => {
  test('rejects bad values', () => {
    const good = JSON.parse(JSON.stringify(T));
    expect(() => validateTable(good)).not.toThrow();
    for (const mut of [
      (t: any) => { t.tlds.com.cents = 0; }, (t: any) => { t.tlds.com.cents = 10000; }, (t: any) => { t.tlds.com.cents = 11.5; },
      (t: any) => { t.tlds.com.rdap = 'http://x/'; }, (t: any) => { t.tlds.com.rdap = 'https://x'; }, (t: any) => { t.tlds = {}; },
    ]) { const t = JSON.parse(JSON.stringify(T)); mut(t); expect(() => validateTable(t)).toThrow(); }
  });
});

describe('POST /api/domain', () => {
  test('ok shape, requested domain first, cents from the table', async () => {
    rdap = (u) => new Response('{}', { status: u.includes('/domain/rivera.net') ? 200 : 404 });
    const res = await POST(ask('rivera.net'));
    expect(res.status).toBe(200);
    const b = await res.json() as any;
    expect(b.ok).toBe(true);
    expect(b.label).toBe('rivera');
    expect(b.results[0]).toEqual({ domain: 'rivera.net', available: false, cents: T.tlds.net.cents });
    expect(b.results.map((r: any) => r.domain).sort()).toEqual(candidates('rivera').sort());
    expect(b.results.find((r: any) => r.domain === 'rivera.com')).toEqual({ domain: 'rivera.com', available: true, cents: T.tlds.com.cents });
    expect(b.note).toBeUndefined();
  });
  test('unsupported tld adds a note and checks the candidates', async () => {
    const b = await (await POST(ask('mybiz.io'))).json() as any;
    expect(b.note).toBe('We register .com, .net and .org.');
    expect(b.results[0].domain).toBe('mybiz.com');
  });
  test('available null when the registry fails', async () => {
    rdap = () => new Response('', { status: 500 });
    const b = await (await POST(ask('rivera'))).json() as any;
    expect(b.results.every((r: any) => r.available === null)).toBe(true);
  });
  test('form data works', async () => {
    const form = new FormData(); form.set('q', 'rivera');
    const res = await POST(new Request('http://localhost/api/domain', { method: 'POST', body: form }));
    expect(res.status).toBe(200);
  });
  test('422 on an invalid name', async () => {
    const res = await POST(ask('!!!'));
    expect(res.status).toBe(422);
    const b = await res.json() as any;
    expect(b.ok).toBe(false);
    expect(typeof b.error).toBe('string');
  });
  test('429 after 30 searches from one IP', async () => {
    for (let i = 0; i < 30; i++) expect((await POST(ask('rivera', '9.9.9.9'))).status).toBe(200);
    expect((await POST(ask('rivera', '9.9.9.9'))).status).toBe(429);
    expect((await POST(ask('rivera', '8.8.8.8'))).status).toBe(200);
  });
  test('503 when the price table is broken', async () => {
    const file = join(import.meta.dir, '..', 'data', 'domain-price.json');
    const good = readFileSync(file, 'utf8');
    try {
      writeFileSync(file, '{ "tlds": { "com": { "cents": 0 } } }');
      const res = await POST(ask('rivera'));
      expect(res.status).toBe(503);
      expect(((await res.json()) as any).ok).toBe(false);
    } finally { writeFileSync(file, good); }
  });
});
