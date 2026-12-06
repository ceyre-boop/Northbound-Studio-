/* scripts/hero-poster.mjs — draw the homepage's still of Buddy from the live scene.
 *
 *   bun run dev                       (in another terminal)
 *   bun scripts/hero-poster.mjs [http://localhost:8097]
 *
 * The still (brand/hero/buddy-<width>.webp) is the first thing the homepage
 * paints, and the live Buddy fades in over it. Both come from the same camera,
 * so the still is drawn by the live scene itself in its poster mode
 * (?hero=poster, js/home/hero-buddy.js): only the 2.2 x 2.45 m window around
 * him, on a transparent ground, at a given number of pixels per metre.
 * Re-run it whenever the model, the lights or the rest pose change, or the
 * still and the live Buddy will no longer line up.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] || 'http://localhost:8097';
const OUT = join(import.meta.dir ?? new URL('.', import.meta.url).pathname, '..', 'brand', 'hero');
const SIZES = [{ width: 800, quality: 0.82 }, { width: 1200, quality: 0.8 }];
const WINDOW_W = 2.2;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const { width, quality } of SIZES) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const ppm = width / WINDOW_W;
    await page.goto(`${BASE}/?hero=poster&motion=full&ppm=${ppm}&quality=${quality}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.NB_HERO && window.NB_HERO.state !== 'loading', null, { timeout: 30000 });
    const { state, poster } = await page.evaluate(async () => { await window.NB_HERO.ready; return { state: window.NB_HERO.state, poster: window.NB_HERO.poster }; });
    if (state !== 'poster' || !poster || !poster.startsWith('data:image/webp')) throw new Error(`no poster at ${width}w: state=${state} ${errors.join('; ')}`);
    const bytes = Buffer.from(poster.split(',')[1], 'base64');
    const file = join(OUT, `buddy-${width}.webp`);
    writeFileSync(file, bytes);
    console.log(`${file}  ${(bytes.length / 1024).toFixed(1)} KB`);
    await page.close();
  }
} finally {
  await browser.close();
}
