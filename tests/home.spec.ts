/* The homepage, December 2026.
 *
 * The hero holds four things and no more: Buddy, live, as the background
 * (the product; nothing to tap, no video), what Northbound is, the
 * bottleneck, and one banner that goes straight to checkout. Below it, the
 * bottleneck story is one canvas driven by scroll.
 *
 * Pinned down: that shape, on a phone and a desktop; who gets the live
 * Buddy and who keeps the still (the same picture); that he stops moving
 * on his own (WCAG 2.2.2: motion only in the short intro, then only when
 * the visitor moves); that the story follows the scroll and stands still
 * for reduced motion; and that the page stays clean.
 */
import { test, expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';

const BASE = 'http://localhost:' + (process.env.NB_PORT ?? 8099);
const HERO_FILES = /three-home|hero-buddy|buddy-model|buddy\.glb/;

/* A fresh context without the suite's nb_gl=off cookie, at the project's size. */
const open: BrowserContext[] = [];
test.afterEach(async () => { while (open.length) await open.pop()!.close(); });
async function visit(browser: Browser, info: TestInfo, opts: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({
    viewport: info.project.use.viewport,
    hasTouch: info.project.use.hasTouch,
    reducedMotion: info.project.use.reducedMotion,
    storageState: { cookies: [], origins: [] },
    ...opts,
  });
  open.push(ctx);
  return ctx.newPage();
}
function watchFiles(page: Page) {
  const fetched: string[] = [];
  page.on('request', (r) => { if (HERO_FILES.test(r.url())) fetched.push(r.url()); });
  return fetched;
}
const ready = (page: Page) => page.evaluate(() => (window as any).NB_HERO.ready);

test.describe('the hero: four things', () => {
  test('Buddy, what Northbound is, the bottleneck, and one way in', async ({ page }) => {
    await page.goto('/');
    const hero = page.locator('section.hero');
    await expect(hero.locator('.hero-stage')).toHaveAttribute('aria-hidden', 'true');
    await expect(hero.locator('.hero-poster')).toBeVisible();
    await expect(hero.locator('h1')).toHaveCount(1);
    await expect(hero.locator('h1')).toContainText('Northbound');
    await expect(hero.locator('h1')).toContainText('bottleneck');
    await expect(hero.locator('.hero-lede')).toBeVisible();
    const way = hero.locator('a');
    await expect(way).toHaveCount(1);
    await expect(way).toHaveAttribute('href', 'checkout.html');
    await expect(way).toContainText('free website');
    // nothing to press to make him play, here or anywhere on the page
    await expect(hero.locator('button, input, select, textarea')).toHaveCount(0);
    await expect(page.locator('video')).toHaveCount(0);
    await expect(page.locator('header a.head-cta')).toHaveAttribute('href', 'checkout.html');
    // and no fifth thing: every piece of text in the hero is the title, the description or the banner
    const strays = await hero.evaluate((el) => {
      const keep = el.querySelectorAll('h1, .hero-lede, a.hero-cta');
      const out: string[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.textContent!.trim()) continue;
        if (![...keep].some((k) => k.contains(n))) out.push(n.textContent!.trim());
      }
      return out;
    });
    expect(strays).toEqual([]);
  });

  test('all four are on the first screen', async ({ page }) => {
    await page.goto('/');
    const H = await page.evaluate(() => innerHeight);
    for (const sel of ['.hero-poster', 'h1.hero-title', '.hero-lede', '.hero a.hero-cta']) {
      const box = await page.locator(sel).boundingBox();
      expect(box, sel).not.toBeNull();
      expect(box!.y, `${sel} starts on screen`).toBeGreaterThanOrEqual(0);
      if (sel !== '.hero-poster') expect(box!.y + box!.height, `${sel} ends on screen`).toBeLessThanOrEqual(H);
    }
  });

  test('the banner takes you straight to checkout', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero a.hero-cta').click();
    await page.waitForURL(/\/checkout\.html$/, { timeout: 5_000 });
  });

  test('with JavaScript off the hero still reads, and still has Buddy', async ({ browser }, info) => {
    const page = await visit(browser, info, { javaScriptEnabled: false });
    await page.goto(BASE + '/');
    await expect(page.locator('.hero-poster')).toBeVisible();
    await expect(page.locator('h1.hero-title')).toBeVisible();
    await expect(page.locator('.hero a.hero-cta')).toBeVisible();
    await expect(page.locator('.hero canvas.hero-canvas')).toHaveCount(0);
  });
});

test.describe('who gets the live Buddy', () => {
  test.describe.configure({ timeout: 60_000 });

  test('motion on: he loads after the page, over the same picture', async ({ browser }, info) => {
    test.skip(info.project.use.reducedMotion === 'reduce', 'motion on only');
    const page = await visit(browser, info);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveClass(/\bhero3d\b/);
    await page.waitForFunction(() => (window as any).NB_HERO, null, { timeout: 20_000 });
    expect(await ready(page), 'live Buddy failed: ' + await page.evaluate(() => (window as any).NB_HERO.state)).toBe(true);
    await expect(page.locator('.hero-stage')).toHaveClass(/\bis-live\b/);
    await expect(page.locator('.hero-stage canvas.hero-canvas')).toHaveCount(1);
    await expect(page.locator('.hero-poster')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  for (const [why, opts, init] of [
    ['reduced motion', { reducedMotion: 'reduce' as const }, null],
    ['Save-Data', {}, () => Object.defineProperty(navigator, 'connection', { value: { saveData: true } })],
  ] as const) {
    test(`${why}: the still only, and none of his files`, async ({ browser }, info) => {
      const page = await visit(browser, info, opts);
      if (init) await page.addInitScript(init);
      const fetched = watchFiles(page);
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).not.toHaveClass(/\bhero3d\b/);
      await expect(page.locator('.hero-poster')).toBeVisible();
      await expect(page.locator('.hero canvas.hero-canvas')).toHaveCount(0);
      expect(fetched).toEqual([]);
    });
  }

  test('the suite switch (nb_gl=off) keeps the still', async ({ page }) => {
    const fetched = watchFiles(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).not.toHaveClass(/\bhero3d\b/);
    await expect(page.locator('.hero canvas.hero-canvas')).toHaveCount(0);
    expect(fetched).toEqual([]);
  });

  test('he stops moving on his own after the intro', async ({ browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'desktop only');
    const page = await visit(browser, info);
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => (window as any).NB_HERO, null, { timeout: 20_000 });
    expect(await ready(page)).toBe(true);
    // the intro is under five seconds; give software rendering some room
    await page.waitForFunction(() => (window as any).NB_HERO.state === 'settled', null, { timeout: 15_000, polling: 250 });
    const a = await page.evaluate(() => (window as any).NB_HERO.frames);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as any).NB_HERO.frames), 'frames drawn with nobody moving').toBe(a);
  });

  /* The system he runs (js/home/hero-system.js) is a flat canvas for everyone:
     it plays its intro once, then only moves when the visitor does (WCAG 2.2.2). */
  test('the system around him plays once, then holds still', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-reduced', 'phone and desktop');
    await page.goto('/', { waitUntil: 'load' });
    await expect(page.locator('.hero canvas.hero-system')).toHaveCount(1);
    await page.waitForFunction(() => (window as any).NB_SYSTEM?.state === 'settled', null, { timeout: 12_000, polling: 250 });
    expect(await page.evaluate(() => (window as any).NB_SYSTEM.handled), 'no work reached Buddy in the intro').toBeGreaterThan(0);
    const a = await page.evaluate(() => (window as any).NB_SYSTEM.frames);
    await page.waitForTimeout(1500);
    expect(await page.evaluate(() => (window as any).NB_SYSTEM.frames), 'the system kept drawing with nobody moving').toBe(a);
  });

  test('reduced motion: the system is one still frame', async ({ browser }, info) => {
    const page = await visit(browser, info, { reducedMotion: 'reduce' });
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as any).NB_SYSTEM.state)).toBe('still');
    const painted = await page.locator('.hero canvas.hero-system').evaluate((c: HTMLCanvasElement) => {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i]) return true;
      return false;
    });
    expect(painted, 'the still frame is blank').toBe(true);
  });
});

/* The desktop-reduced project's `reducedMotion` never reaches the `page`
   fixture (matchMedia reads false there), so these open their own contexts
   for reduced motion and run once per phone and desktop. */
test.describe('the bottleneck story', () => {
  test('follows the scroll, beat by beat', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-reduced', 'phone and desktop');
    await page.goto('/');
    const story = page.locator('.story');
    await expect(story.locator('canvas.story-canvas')).toHaveCount(1);
    await expect(story.locator('.beat')).toHaveCount(4);
    const at = async (f: number) => {
      await page.evaluate((f) => {
        const s = document.querySelector('.story') as HTMLElement;
        scrollTo(0, s.offsetTop + f * (s.offsetHeight - innerHeight));
      }, f);
      await page.waitForTimeout(250);
    };
    for (const [f, beat] of [[0.1, '0'], [0.36, '1'], [0.6, '2'], [0.95, '3']] as const) {
      await at(f);
      await expect(story).toHaveAttribute('data-beat', beat);
      await expect(story.locator('.beat.is-on')).toHaveCount(1);
    }
    const size = await story.locator('canvas.story-canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
    expect(size[0]).toBeGreaterThan(100);
    expect(size[1]).toBeGreaterThan(100);
  });

  test('reduced motion: it stands still on the answer, every beat readable', async ({ browser }, info) => {
    test.skip(info.project.name === 'desktop-reduced', 'phone and desktop');
    const page = await visit(browser, info, { reducedMotion: 'reduce' });
    await page.goto(BASE + '/');
    const story = page.locator('.story');
    await expect(story).toHaveClass(/\bis-static\b/);
    await expect(story).toHaveAttribute('data-beat', '3');
    await expect(story.locator('.beat.is-on')).toHaveCount(4);
  });
});

test.describe('the page stays clean', () => {
  test('no errors, no sideways scroll, top to bottom', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('/', { waitUntil: 'networkidle' });
    const H = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < H; y += 600) { await page.evaluate((y) => scrollTo(0, y), y); await page.waitForTimeout(60); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('the wordmark twice, header and footer', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('img[alt="Northbound Studio"]')).toHaveCount(2);
  });

  test('the headline is there at first paint: no entrance, no transform', async ({ page }) => {
    await page.goto('/?motion=full');
    const h1 = page.locator('h1.hero-title');
    await expect(h1).toBeVisible();
    expect(await h1.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    expect(await h1.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
});

test.describe('getting around', () => {
  test('the skip link lands the next Tab inside the page, past the header', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.locator('a.skip')).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true);
  });

  test('nav anchors and Page Down both move the page', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'the section nav shows on desktop only');
    await page.goto('/');
    await page.click('.site-nav a[href="#how"]');
    await page.waitForFunction(() => Math.abs(document.getElementById('how')!.getBoundingClientRect().top) < 120, null, { timeout: 5_000 });
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('h1.hero-title');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => scrollY > 200, null, { timeout: 5_000 });
  });

  test('a section that has arrived stays arrived', async ({ page }, info) => {
    test.skip(info.project.name === 'desktop-reduced', 'phone and desktop');
    await page.goto('/?motion=full');
    const how = page.locator('#how');
    await how.scrollIntoViewIfNeeded();
    await expect(how).toHaveClass(/\bis-in\b/);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(300);
    await expect(how).toHaveClass(/\bis-in\b/);
  });
});
