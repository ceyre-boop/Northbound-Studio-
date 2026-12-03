// Northbound has no location (Colin, 2026-12-02: "northbound is not located anywhere"). No page, email, share
// image or structured data says where the studio is. The sample sites under sites/ are made-up businesses and are
// allowed their own towns. The terms keep their governing-law line: that is law, not an address.
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const files = [...readdirSync(root).filter((f) => /\.(html|txt|xml)$/.test(f)), 'brand/og.svg', 'js/content.js', ...readdirSync(join(root, 'api')).filter((f) => f.endsWith('.ts')).map((f) => `api/${f}`), 'lib/license.ts'];
const PLACE = /grand ledge|swartz creek|\bflint\b|po box|addressLocality|streetAddress|"address"/i;

describe('Northbound shows no location', () => {
  test('no town, PO box or postal address on any page, email, share image or structured data', () => {
    const hits = files.filter((f) => PLACE.test(readFileSync(join(root, f), 'utf8').replace(/governed by the laws of the State of Michigan/g, '')));
    expect(hits).toEqual([]);
  });
  test('the share image names no price (the no-prices rule covers images too)', () => {
    expect(readFileSync(join(root, 'brand/og.svg'), 'utf8')).not.toMatch(/\$\s?\d/);
  });
});
