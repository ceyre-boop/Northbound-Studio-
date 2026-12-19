// desk.html: Buddy at his desk. It loads clean, the three things work by mouse
// and by keyboard, the buttons go to the right checkout, and it still works with
// Reduce Motion, with no 3D and with no JavaScript.
import { test, expect, type Page } from '@playwright/test';

type Desk = { state: string; frames: number; painted: number; shown: number; move: string | null };
const desk = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { NB_DESK: Desk }).NB_DESK }));
const live = (page: Page) => page.waitForFunction(() => {
  const d = (window as unknown as { NB_DESK?: Desk }).NB_DESK;
  return !!d && d.state === 'live' && d.frames > 5;
}, null, { timeout: 30_000 });
const on = (page: Page) => page.locator('.pick.is-on .pick-btn');

function watch(page: Page) {
  const bad: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || /desk-scene/.test(m.text())) bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(String(e)));
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  return bad;
}

test('loads clean, fits the screen and puts the picked thing on his monitor', async ({ page }) => {
  const bad = watch(page);
  await page.goto('/desk.html?motion=full');
  await live(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(on(page)).toHaveText('Websites');
  await page.getByRole('button', { name: 'Social' }).click();
  await expect(on(page)).toHaveText('Social');
  await expect(page.getByRole('button', { name: 'Social' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await desk(page)).shown, { timeout: 30_000 }).toBe(2);
  expect(bad).toEqual([]);
});

test('works from the keyboard', async ({ page }) => {
  await page.goto('/desk.html?motion=full');
  await live(page);
  await page.getByRole('button', { name: 'Inbox' }).focus();
  await page.keyboard.press('Enter');
  await expect(on(page)).toHaveText('Inbox');
  await expect.poll(async () => (await desk(page)).shown, { timeout: 30_000 }).toBe(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('.pick.is-on a')).toBeFocused();
});

test('each button goes to its own checkout, and only the open one shows', async ({ page }) => {
  await page.goto('/desk.html');
  for (const [name, need] of [['Websites', 'site'], ['Inbox', 'inbox'], ['Social', 'social']]) {
    await page.getByRole('button', { name }).click();
    const links = page.locator('.pick-body a:visible');
    await expect(links).toHaveCount(1);
    await expect(links).toHaveAttribute('href', `checkout.html?need=${need}`);
  }
});

test('Reduce Motion: he sits with the screen already round, the websites still scroll, and picks still work', async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ reducedMotion: 'reduce', baseURL })).newPage();
  const bad = watch(page);
  await page.goto('/desk.html');
  await live(page);
  const before = (await desk(page)).painted;
  await expect.poll(async () => (await desk(page)).painted, { timeout: 30_000 }).toBeGreaterThan(before + 20);
  await page.getByRole('button', { name: 'Inbox' }).click();
  await expect.poll(async () => (await desk(page)).shown, { timeout: 30_000 }).toBe(1);
  expect(bad).toEqual([]);
  await page.context().close();
});

test('no 3D: a still picture, and the page works the same', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
      return /webgl/.test(String(a[0])) ? null : (get as (...x: unknown[]) => unknown).apply(this, a);
    } as typeof get;
  });
  await page.goto('/desk.html');
  await expect(page.locator('img.desk-still')).toBeVisible();
  await page.getByRole('button', { name: 'Social' }).click();
  await expect(page.locator('.pick-body a:visible')).toHaveAttribute('href', 'checkout.html?need=social');
});

test('the graphics drop out: the still picture takes over', async ({ page }) => {
  await page.goto('/desk.html?motion=full');
  await live(page);
  await page.evaluate(() => (document.querySelector('.desk-scene canvas') as HTMLCanvasElement)
    .getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(page.locator('img.desk-still')).toBeVisible();
  expect((await desk(page)).state).toBe('off:lost');
  await page.getByRole('button', { name: 'Inbox' }).click();
  await expect(page.locator('.pick-body a:visible')).toHaveAttribute('href', 'checkout.html?need=inbox');
});

test('no JavaScript: the picture, the words and three plain links', async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false, baseURL })).newPage();
  await page.goto('/desk.html');
  await expect(page.locator('img.desk-still')).toBeVisible();
  await expect(page.locator('.pick-body a:visible')).toHaveCount(3);
  await page.context().close();
});

test('the homepage links here and loads none of it', async ({ page }) => {
  const extra: string[] = [];
  page.on('request', (r) => { if (/desk/.test(new URL(r.url()).pathname)) extra.push(r.url()); });
  await page.goto('/');
  await expect(page.locator('.head-nav a[href="/desk"]')).toHaveCount(1);
  await expect(page.locator('.foot a[href="/desk"]')).toHaveCount(1);
  await page.waitForLoadState('load');
  expect(extra).toEqual([]);
});
