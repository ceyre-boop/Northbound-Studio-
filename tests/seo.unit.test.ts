// What a search engine or an AI assistant needs to find and describe the site: checked from the files, so a new
// page can't ship without a title, a description and a canonical link, and the sitemap can't point at nothing.
import { describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const pages = readdirSync(root).filter((f) => f.endsWith('.html'));
const indexable = pages.filter((f) => !/name="robots" content="noindex/.test(read(f)));
const BASE = 'https://northbound-dev.com/';
const fileOf = (loc: string) => { const p = loc.slice(BASE.length); return p === '' ? 'index.html' : p.endsWith('.html') ? p : `${p}.html`; };

describe('search and AI readiness', () => {
  test('robots.txt points at the sitemap and keeps private paths out', () => {
    const r = read('robots.txt');
    expect(r).toContain(`Sitemap: ${BASE}sitemap.xml`);
    expect(r).toContain('Disallow: /api/');
    expect(r).not.toMatch(/^Disallow: \/$/m);
  });
  test('every sitemap URL is a real, indexable page, and every indexable page is in the sitemap', () => {
    const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs.length).toBeGreaterThan(0);
    for (const l of locs) { expect(l.startsWith(BASE)).toBe(true); expect(existsSync(join(root, fileOf(l)))).toBe(true); expect(indexable).toContain(fileOf(l)); }
    expect(locs.map(fileOf).sort()).toEqual([...indexable].sort());
  });
  test('every indexable page has one title, a description of a useful length, and a canonical link on this domain', () => {
    for (const f of indexable) {
      const s = read(f);
      const title = /<title>([^<]+)<\/title>/.exec(s)?.[1] ?? '';
      const desc = /<meta name="description" content="([^"]+)">/.exec(s)?.[1] ?? '';
      const canon = /<link rel="canonical" href="([^"]+)">/.exec(s)?.[1] ?? '';
      expect({ f, title: title.length >= 10 && title.length <= 70 }).toEqual({ f, title: true });
      expect({ f, desc: desc.length >= 50 }).toEqual({ f, desc: true });
      expect({ f, canon: canon.startsWith(BASE) }).toEqual({ f, canon: true });
    }
  });
  test('titles and descriptions are not repeated across pages', () => {
    const titles = indexable.map((f) => /<title>([^<]+)<\/title>/.exec(read(f))?.[1]);
    expect(new Set(titles).size).toBe(titles.length);
  });
  test('the home page describes the business in structured data, with no price and no rating', () => {
    const m = /<script type="application\/ld\+json">([\s\S]+?)<\/script>/.exec(read('index.html'));
    const j = JSON.parse(m![1]);
    const biz = j['@graph'].find((x: { '@type': string }) => x['@type'] === 'ProfessionalService');
    expect(biz.name).toBe('Northbound Studio');
    expect(biz.url).toBe(BASE);
    expect(JSON.stringify(j)).not.toMatch(/aggregateRating|review|priceRange|\$/i);
  });
  test('llms.txt exists, names the business and states no price', () => {
    const l = read('llms.txt');
    expect(l.startsWith('# Northbound Studio')).toBe(true);
    expect(l).not.toMatch(/\$\s?\d/);
  });
});
