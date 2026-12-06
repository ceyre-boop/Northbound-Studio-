/* The homepage, and its two doors.
 *
 * Plans/DECISIONS.md #2: automations are the main product. The page says so
 * first (what Northbound is, the bottleneck, what we build), and its way in
 * is the free website (decided 2026-12-05), which leads to checkout. #21: no
 * price anywhere but checkout, so every door to the free website goes to
 * checkout.html, the one page that shows a figure. The other door is the
 * "what slows you down" form. These specs pin both, and one thing found on
 * the way: the wordmark drawn in a cream that vanished on the cream page.
 * The hero itself (live Buddy, the four things) is pinned in home.spec.ts.
 */
import { test, expect } from '@playwright/test';
import { START_SITE_HREF } from '../js/config.js';

test.describe('homepage — automations are the product, the free website is the door', () => {
  test('what we build comes before the free website', async ({ page }) => {
    await page.goto('/');
    const order = await page.locator('main section[id]').evaluateAll((els) => els.map((e) => e.id));
    for (const id of ['bottleneck', 'automations', 'free-website', 'contact']) expect(order, id).toContain(id);
    expect(order.indexOf('automations')).toBeLessThan(order.indexOf('free-website'));
  });

  test('every door to the free website goes to checkout, with or without JavaScript', async ({ page, browser }) => {
    expect(START_SITE_HREF).toBe('checkout.html');
    // the "I want this" tiles add ?need=<their job> so checkout starts at question 2
    const door = /^checkout\.html(\?need=(inbox|followups|scheduling|social|paperwork|site|other))?$/;
    await page.goto('/');
    const doors = page.locator('a[href*="checkout"]');
    const n = await doors.count();
    expect(await page.locator(`a[href="${START_SITE_HREF}"]`).count()).toBeGreaterThanOrEqual(4);
    for (const a of await doors.all()) await expect(a).toHaveAttribute('href', door);
    expect(await page.locator('a[href^="mailto:colineyre"]').count()).toBe(0);
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const plain = await ctx.newPage();
    await plain.goto('/');
    await expect(plain.locator('a[href*="checkout"]')).toHaveCount(n);
    for (const a of await plain.locator('a[href*="checkout"]').all()) await expect(a).toHaveAttribute('href', door);
    await ctx.close();
  });

  test('the form posts to the quote endpoint and asks only for what an answer needs', async ({ page }) => {
    await page.goto('/');
    const form = page.locator('#contact form');
    await expect(form).toHaveAttribute('action', '/api/quote');
    await expect(form).toHaveAttribute('method', 'post');
    for (const name of ['need', 'name', 'email', 'phone']) await expect(form.locator(`[name="${name}"]`)).toHaveAttribute('required', '');
    await expect(form.locator('[name="business"]')).toHaveCount(1);
    await expect(form.locator('[name="nb_hp_7"]')).toHaveCount(1);
  });

  test('the wordmark is drawn in a colour that shows on the page', async ({ page }) => {
    // The ground has changed colour before (cream, then smoky grey) and the
    // wordmark once vanished into it. Whatever the palette, the mark's fill
    // must contrast with the body behind it.
    await page.goto('/');
    const marks = page.locator('img[alt="Northbound Studio"]');
    expect(await marks.count()).toBe(2);
    const src = await marks.first().getAttribute('src');
    const svg = await (await page.request.get(src!)).text();
    const fill = (svg.match(/fill="(?:var\([^,]+,\s*)?(#[0-9a-fA-F]{6})/) || [])[1];
    expect(fill, 'the wordmark has a hex fill').toBeTruthy();
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
    const [r, g, b] = bg.match(/\d+/g)!.map(Number);
    const bgLum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    expect(Math.abs(lum(fill!) - bgLum), `wordmark ${fill} on ${bg}`).toBeGreaterThan(0.4);
  });

  test('no horizontal scroll at 390 or 1280', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `at ${width}px`).toBeLessThanOrEqual(0);
    }
  });

  test('zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto('/');
    expect(errors).toEqual([]);
  });
});

test.describe('the questions, the counter and the landing pages wear the same clothes', () => {
  for (const path of ['/build.html', '/checkout.html', '/account.html', '/account-received.html', '/order-paid.html', '/domain-paid.html', '/order-received.html']) {
    test(`${path}: the homepage's ground and wordmark, email instead of a phone number`, async ({ page }) => {
      await page.goto('/');
      const homeBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const homeMark = await page.locator('header img[alt="Northbound Studio"]').getAttribute('src');
      await page.goto(path);
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      expect(bg).toBe(homeBg);
      await expect(page.locator('header img[alt="Northbound Studio"]')).toHaveAttribute('src', homeMark!);
      expect(await page.locator('a[href^="tel:"]').count()).toBe(0);
      await expect(page.locator('header a[href^="mailto:"]')).toHaveCount(1);
    });
  }
  test('/thanks.html: the homepage\'s ground, no phone number', async ({ page }) => {
    await page.goto('/');
    const homeBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.goto('/thanks.html');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(homeBg);
    expect(await page.locator('a[href^="tel:"]').count()).toBe(0);
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  });
});

test.describe('the free website — free, and no price on the page', () => {
  test('the offer says free, hosted free, the domain at cost; nothing from the old menu', async ({ page }) => {
    await page.goto('/');
    const offer = page.locator('#free-website');
    await expect(offer.locator('h2')).toHaveText('Your website is on us.');
    await expect(offer).toContainText('hosted free');
    await expect(offer).toContainText('exactly what it costs us');
    await expect(offer.locator('a[href="checkout.html"]')).toHaveCount(1);
    await expect(offer.locator('a[href="sites.html"]')).toHaveCount(1);

    const body = await page.locator('body').innerText();
    for (const gone of [/\bBeacon\b/, /\bBearing\b/, /\bEngine\b/, /Cheap and Clean/, /Keystone/, /care plan/i, /Live in 7 days/i, /\$100 off/, /Half to start/]) expect(body, String(gone)).not.toMatch(gone);
    expect(body.match(/\$\s?\d[\d,.]*/g), 'a dollar figure on the homepage').toBeNull();
  });
});
