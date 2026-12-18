/* The homepage, from 2026-12-10: the playbook page (was playbook.html).
 *
 * Paper, Brick Sans + Montserrat, Buddy dancing in the hero, and the page
 * grooving on his beat. Then the marquee, the bottleneck story (one canvas
 * driven by scroll), what we build, the receipts, the founder and the reel.
 *
 * Pinned down: the hero's shape and its one way in; the bottleneck follows
 * the scroll; the receipts land on their exact figures; Reduce Motion is
 * calmer, never dead; and the page stays clean.
 */
import { test, expect } from '@playwright/test';

test.describe('the hero', () => {
  test('the headline, what Northbound is, and one way in', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1.hero-title')).toContainText('problem gone');
    await expect(page.locator('.hero-lede')).toBeVisible();
    const cta = page.locator('.hero-action a.btn');
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute('href', 'checkout.html');
  });

  test('the headline and a way to checkout are on the first screen', async ({ page }) => {
    await page.goto('/');
    const H = page.viewportSize()!.height;
    const h1 = await page.locator('h1.hero-title').boundingBox();
    expect(h1!.y).toBeLessThan(H);
    // the header's button is always there; on a desktop the hero's is too
    const onScreen = await page.locator('a.btn[href="checkout.html"]').evaluateAll((els, H) =>
      els.filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom <= H; }).length, H);
    expect(onScreen).toBeGreaterThanOrEqual(1);
  });

  test('with JavaScript off the page still reads', async ({ browser }, info) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: info.project.use.viewport });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('h1.hero-title')).toBeVisible();
    await expect(page.locator('.story .beat').first()).toBeVisible();
    await expect(page.locator('.entry-n').first()).toHaveText('200+');
    await ctx.close();
  });
});

test.describe('the bottleneck story', () => {
  test('follows the scroll, beat by beat', async ({ page }) => {
    await page.goto('/');
    const story = page.locator('.story');
    await expect(story.locator('canvas.story-canvas')).toHaveCount(1);
    await expect(story.locator('.beat')).toHaveCount(4);
    for (const [f, beat] of [[0.1, '0'], [0.36, '1'], [0.6, '2'], [0.95, '3']] as const) {
      await page.evaluate((f) => {
        const s = document.querySelector('.story') as HTMLElement;
        scrollTo(0, s.offsetTop + f * (s.offsetHeight - innerHeight));
      }, f);
      await expect(story).toHaveAttribute('data-beat', beat);
      await expect(story.locator('.beat.is-on')).toHaveCount(1);
    }
    const size = await story.locator('canvas.story-canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height]);
    expect(size[0]).toBeGreaterThan(100);
    expect(size[1]).toBeGreaterThan(100);
  });
});

test.describe('the receipts', () => {
  test('each figure lands on its exact number', async ({ page }) => {
    await page.goto('/');
    await page.locator('#receipts .ledger').scrollIntoViewIfNeeded();
    const n = page.locator('#receipts .entry-n');
    await expect(n).toHaveText(['200+', '1,600+', '16'], { timeout: 10_000 });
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
    await expect(page.locator('.wordmark')).toHaveCount(2);
  });

  test('it is indexed, with the site\'s own title and canonical', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://northbound-dev.com/');
    await expect(page).toHaveTitle(/Northbound Studio/);
  });

  test('Reduce Motion is calmer, never dead: LEDs still blink, nothing bounces, the bands only glide', async ({ browser }, info) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: info.project.use.viewport });
    const page = await ctx.newPage();
    await page.goto('/', { waitUntil: 'networkidle' });
    const names = await page.evaluate(() => document.getAnimations().map((a: any) => a.animationName).filter(Boolean));
    expect(names).toContain('g-blink');
    expect(names).not.toContain('marquee');   // the fast scroll is swapped for a slow glide
    expect(names).toContain('drift');
    expect(names).not.toContain('g-bob');
    expect(names).not.toContain('page-scroll');
    await ctx.close();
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

  test('nav anchors move the page', async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'the section nav shows on desktop only');
    await page.goto('/');
    await page.click('.head-nav a[href="#receipts"]');
    await page.waitForFunction(() => Math.abs(document.getElementById('receipts')!.getBoundingClientRect().top) < 160, null, { timeout: 5_000 });
  });
});
