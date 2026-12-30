// squarespace-domain.html: a client can't get past a screen without the right click, and nothing they type leaves the page.
import { test, expect, type Page } from '@playwright/test';

const EMAIL = 'ceyre@northbound-dev.com';
const title = (p: Page) => p.locator('h1');
const wrong = async (p: Page, act: () => Promise<void>) => {
  const before = await title(p).textContent();
  await act();
  await expect(p.locator('.say.no')).toBeVisible();
  await expect(title(p)).toHaveText(before!);
};
/** Clicks every wrong thing on the screen, then the right one. */
async function pass(p: Page, right: string) {
  const all = await p.locator('[data-hit]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.hit!));
  expect(all).toContain(right);
  for (const w of all.filter((x) => x !== right)) await wrong(p, () => p.locator(`[data-hit="${w}"]`).click());
  await p.locator(`[data-hit="${right}"]`).click();
}

for (const width of [375, 1280]) test.describe(`${width} wide`, () => {
  test.use({ viewport: { width, height: 800 } });

  test('the video waits to be pressed, then plays, and leaves the buttons alone', async ({ page }) => {
    await page.goto('/squarespace-domain.html');
    const v = page.locator('video');
    await expect(v).toBeVisible();
    expect(await v.evaluate((e: HTMLVideoElement) => e.paused && !e.autoplay && e.controls)).toBe(true);
    expect((await page.request.get('/brand/squarespace-domain.jpg')).status()).toBe(200);
    // the test browser may come without H.264; then only the file itself can be checked here
    if (await v.evaluate((e: HTMLVideoElement) => e.canPlayType('video/mp4; codecs="avc1.64002a"'))) {
      await v.evaluate((e: HTMLVideoElement) => { e.muted = true; return e.play(); });
      await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.currentTime)).toBeGreaterThan(0.3);
    } else expect((await page.request.get('/brand/squarespace-domain.mp4')).status()).toBe(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('domain path: only the right clicks and the right address get to the end', async ({ page }) => {
    const posts: string[] = [], bad: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' || r.url().includes('squarespace.com')) posts.push(r.url()); });
    page.on('pageerror', (e) => bad.push(String(e)));
    page.on('response', (r) => { if (r.status() >= 400) bad.push(r.url()); });
    await page.goto('/squarespace-domain.html');
    await page.getByRole('button', { name: /Only for my domain/ }).click();
    await pass(page, 'yourbusiness.com');
    await pass(page, 'Permissions');
    await pass(page, 'Invite domain manager');
    const send = page.getByRole('button', { name: 'Send invitation' });
    await wrong(page, () => send.click());
    await page.getByLabel('Name', { exact: true }).fill('Northbound');
    await page.getByLabel('Email address').fill('ceyre@northbound-dev.co');
    await wrong(page, () => send.click());
    await expect(page.getByRole('link', { name: /Squarespace/ })).toHaveCount(0);
    await page.getByLabel('Email address').fill(EMAIL);
    await send.click();
    await expect(title(page)).toContainText('Now do the real one');
    await expect(page.getByRole('link', { name: 'Open my Squarespace domains' })).toHaveAttribute('href', 'https://account.squarespace.com/domains');
    await expect(page.getByText('Northbound - we make things easier')).toBeVisible();
    await page.locator('figure img').scrollIntoViewIfNeeded();
    expect(await page.locator('figure img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(900);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(posts).toEqual([]);
    expect(bad).toEqual([]);
  });

  test('website path: Manage domains must be on, and nothing else', async ({ page }) => {
    await page.goto('/squarespace-domain.html');
    await page.getByRole('button', { name: /For my website too/ }).click();
    await pass(page, 'Permissions & Ownership');
    await pass(page, 'Invite Contributor');
    await page.getByLabel('Name', { exact: true }).fill('northbound ');
    await page.getByLabel('Email address').fill(EMAIL.toUpperCase());
    const send = page.getByRole('button', { name: 'Invite', exact: true });
    await wrong(page, () => send.click());
    await page.getByLabel('Billing').check();
    await page.getByLabel('Manage domains').check();
    await wrong(page, () => send.click());
    await page.getByLabel('Billing').uncheck();
    await send.click();
    await expect(title(page)).toContainText('Now do the real one');
  });
});

test('a link into the middle still starts at the beginning', async ({ page }) => {
  await page.goto('/squarespace-domain.html#step-4');
  await expect(title(page)).toHaveText('Let us put your new site on your domain.');
});
