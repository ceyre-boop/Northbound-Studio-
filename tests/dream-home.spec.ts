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
  test('the bottleneck, then what we build, then the proof', async ({ page }) => {
    // Since 2026-12-10 the homepage is the playbook page: no separate offer
    // section or quote form; every way in is the free website (checkout).
    await page.goto('/');
    const order = await page.locator('main section[id]').evaluateAll((els) => els.map((e) => e.id));
    expect(order).toEqual(['bottleneck', 'paths', 'receipts', 'founder']);
  });

  test('every door to the free website goes to checkout, with or without JavaScript', async ({ page, browser }) => {
    expect(START_SITE_HREF).toBe('checkout.html');
    // the "I want this" tiles add ?need=<their job> so checkout starts at question 2
    const door = /^checkout\.html(\?need=(inbox|followups|scheduling|social|paperwork|site|other))?$/;
    await page.goto('/');
    const doors = page.locator('a[href*="checkout"]');
    const n = await doors.count();
    expect(await page.locator(`a[href="${START_SITE_HREF}"]`).count()).toBeGreaterThanOrEqual(3);   // header, hero, footer
    for (const a of await doors.all()) await expect(a).toHaveAttribute('href', door);
    expect(await page.locator('a[href^="mailto:colineyre"]').count()).toBe(0);
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const plain = await ctx.newPage();
    await plain.goto('/');
    await expect(plain.locator('a[href*="checkout"]')).toHaveCount(n);
    for (const a of await plain.locator('a[href*="checkout"]').all()) await expect(a).toHaveAttribute('href', door);
    await ctx.close();
  });

  test('the wordmark is drawn in a colour that shows on the page', async ({ page }) => {
    // The ground has changed colour before and the wordmark once vanished
    // into it. It is text now (Montserrat); its colour must contrast with the body.
    await page.goto('/');
    const marks = page.locator('.wordmark');
    expect(await marks.count()).toBe(2);
    const lum = (rgb: string) => { const [r, g, b] = rgb.match(/\d+/g)!.map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    const fg = await marks.first().evaluate((e) => getComputedStyle(e).color);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(Math.abs(lum(fg) - lum(bg)), `wordmark ${fg} on ${bg}`).toBeGreaterThan(0.4);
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
    test(`${path}: checkout's ground and wordmark, email instead of a phone number`, async ({ page }) => {
      // The questions and landing pages match each other (checkout.html is the
      // reference); the homepage moved to the paper look on 2026-12-10.
      await page.goto('/checkout.html');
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
  test('/thanks.html: checkout\'s ground, no phone number', async ({ page }) => {
    await page.goto('/checkout.html');
    const homeBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.goto('/thanks.html');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(homeBg);
    expect(await page.locator('a[href^="tel:"]').count()).toBe(0);
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(1);
  });
});

test.describe('the free website — free, and no price on the page', () => {
  test('the offer says free and hosted free; nothing from the old menu', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.hero-action a.btn')).toHaveText(/free website/i);
    await expect(page.locator('.hero-sub')).toContainText('hosted free');
    const body = await page.locator('body').innerText();
    for (const gone of [/\bBeacon\b/, /\bBearing\b/, /\bEngine\b/, /Cheap and Clean/, /Keystone/, /care plan/i, /Live in 7 days/i, /\$100 off/, /Half to start/]) expect(body, String(gone)).not.toMatch(gone);
    expect(body.match(/\$\s?\d[\d,.]*/g), 'a dollar figure on the homepage').toBeNull();
  });
});
