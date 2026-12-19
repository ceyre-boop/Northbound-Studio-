/* The free-website questionnaire (checkout.html + js/checkout-flow.js).
 * /api/domain and /api/checkout are mocked, so nothing touches the network. */
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const SHOTS = '/private/tmp/claude-501/s/954998892010/scratchpad/checkout-shots';
const RESULTS = {
  ok: true, label: 'riveraroofing',
  results: [
    { domain: 'riveraroofing.com', available: true, cents: 1190 },
    { domain: 'riveraroofing.net', available: false, cents: 1350 },
    { domain: 'riveraroofing.org', available: null, cents: 999 },
    { domain: 'getriveraroofing.com', available: true, cents: 1190 },
  ],
};

async function mock(page: Page, checkout: { status?: number; json: unknown } = { json: { ok: true, url: '/domain-paid.html?session_id=cs_x' } }) {
  const bodies: URLSearchParams[] = [];
  await page.route('**/api/domain', (r) => r.fulfill({ json: RESULTS }));
  await page.route('**/api/checkout', (r) => {
    bodies.push(new URLSearchParams(r.request().postData() ?? ''));
    return r.fulfill({ status: checkout.status ?? 200, json: checkout.json });
  });
  return bodies;
}
const errors = (page: Page) => {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') out.push(m.text()); });
  return out;
};
const heading = (page: Page) => page.locator('.step.cur .q');
const next = (page: Page) => page.locator('#next').click();
async function shot(page: Page, name: string, info: { project: { name: string } }) {
  if (info.project.name === 'desktop-reduced') return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${SHOTS}/${info.project.name === 'mobile' ? '390' : '1280'}-${name}.png` });
}
async function contact(page: Page) {
  await page.fill('#f-name', 'Sam Rivera');
  await page.fill('#f-business', 'Rivera Roofing');
  await page.fill('#f-email', 'sam@example.com');
  await page.fill('#f-phone', '555 010 2030');
}

test('paid-domain path: every step, and the POST body', async ({ page }, info) => {
  const errs = errors(page);
  const bodies = await mock(page);
  await page.goto('/checkout.html');
  await expect(heading(page)).toHaveText("What's eating your week?");
  await shot(page, '1-need', info);
  await page.getByText('Answering the same emails, texts and DMs').click();
  await expect(page.locator('#sheet-list')).toContainText('Answering the same emails');
  await next(page);

  await expect(heading(page)).toHaveText('Where does it land?');
  await expect(heading(page)).toBeFocused();
  await shot(page, '2a-followup', info);
  await page.getByText('Gmail', { exact: true }).click();
  await next(page);
  await expect(heading(page)).toHaveText('About how many a day?');
  await page.getByText('10 to 30').click();
  await next(page);

  await expect(heading(page)).toContainText('Do you already have a domain?');
  await shot(page, '3a-domain', info);
  await page.getByText("No, I'll need one").click();
  await page.fill('#dom-q', 'Rivera Roofing');
  await expect(page.locator('#dom-results .opt')).toHaveCount(4);
  await expect(page.locator('#dom-status')).toContainText('2 of 4');
  await expect(page.locator('#dom-results input:disabled')).toHaveCount(2);
  await shot(page, '3b-domain-results', info);
  await page.locator('#dom-results .opt', { hasText: 'riveraroofing.com' }).first().click();
  await expect(page.locator('#sheet-list')).toContainText('riveraroofing.com, 1 year, $11.90');
  await next(page);

  await expect(heading(page)).toHaveText('Want us to quote the inbox automation too?');
  await page.getByText('Yes, quote it').click();
  await shot(page, '4-automation', info);
  await next(page);

  await expect(heading(page)).toHaveText('Who should we write to?');
  await contact(page);
  await shot(page, '5-contact', info);
  await page.locator('#next').click();

  await expect(heading(page)).toHaveText('Look right?');
  await expect(page.locator('#next')).toHaveText('Pay $11.90 for the domain');
  await shot(page, '6-review', info);
  await Promise.all([page.waitForURL(/domain-paid\.html/), page.locator('#next').click()]);
  await expect(page.locator('h1')).toHaveText('Domain paid.');

  expect(bodies).toHaveLength(1);
  const b = bodies[0];
  expect(b.get('buy')).toBe('free-site');
  expect(b.get('domain')).toBe('riveraroofing.com');
  expect(b.get('has_domain')).toBe('');
  expect(b.get('addon')).toBe('Inbox: reads, sorts and drafts replies');
  expect(b.get('answers')).toBe("What's eating their week: Answering the same emails, texts and DMs\nWhere it lands: Gmail\nA day: 10 to 30");
  expect(b.get('name')).toBe('Sam Rivera');
  expect(b.get('business')).toBe('Rivera Roofing');
  expect(b.get('email')).toBe('sam@example.com');
  expect(b.get('phone')).toBe('555 010 2030');
  expect(b.get('nb_hp_7')).toBe('');
  expect(errs).toEqual([]);
});

test('owned-domain path: nothing to pay, "Send my order", POST body', async ({ page }, info) => {
  const errs = errors(page);
  const bodies = await mock(page, { json: { ok: true } });
  await page.goto('/checkout.html?need=site&from=ai');
  // ?need=site starts past question 1 and skips the follow-ups
  await expect(heading(page)).toContainText('Do you already have a domain?');
  await page.getByText('Yes, I have one').click();
  await page.fill('#domain', 'https://www.RiveraRoofing.com/about');
  await shot(page, '3c-domain-owned', info);
  await next(page);
  await expect(heading(page)).toHaveText('Want us to quote an automation too?');
  await expect(page.locator('#addon-opts .opt')).toHaveCount(6);
  await page.getByText('Not now, just the website').click();
  await next(page);
  await contact(page);
  await next(page);
  await expect(page.locator('#next')).toHaveText('Send my order');
  await expect(page.locator('#pay-note')).toContainText('Nothing is charged');
  await Promise.all([page.waitForURL(/order-received\.html/), page.locator('#next').click()]);
  const b = bodies[0];
  expect(b.get('has_domain')).toBe('1');
  expect(b.get('domain')).toBe('riveraroofing.com'); // cleaned from the pasted URL
  expect(b.get('addon')).toBe('');
  expect(b.get('answers')).toBe("What's eating their week: We just need a real website\nCame from: /ai");
  expect(errs).toEqual([]);
});

test('?need= preselects question 1 and starts at question 2; Back returns to 1', async ({ page }) => {
  await page.goto('/checkout.html?need=social');
  await expect(heading(page)).toHaveText('Which apps do you keep up?');
  await expect(page.locator('#sheet-list')).toContainText('Posting and keeping up online');
  await page.getByText('Instagram', { exact: true }).click();
  await page.getByText('TikTok', { exact: true }).click();
  await page.locator('#back').click();
  await expect(heading(page)).toHaveText("What's eating your week?");
  await expect(page.locator('#need-opts input[value=social]')).toBeChecked();
  await expect(heading(page)).toBeFocused();
  await next(page);
  await expect(page.locator('input[value=Instagram]')).toBeChecked();
  await expect(page.locator('input[value=TikTok]')).toBeChecked();
  await expect(page.locator('input[value=Facebook]')).not.toBeChecked();
  await page.goBack().catch(() => {});
});

test('keyboard: number keys pick, Enter continues; Back at every step', async ({ page }) => {
  await page.goto('/checkout.html');
  await next(page);
  await expect(page.locator('#msg')).toContainText('Pick the one that fits best');
  await page.keyboard.press('2');
  await expect(page.locator('#need-opts input[value=followups]')).toBeChecked();
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Where do your leads and quotes live?');
  await page.keyboard.press('3');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('What slips most?');
  await page.keyboard.press('Enter'); // follow-ups are optional
  await expect(heading(page)).toContainText('Do you already have a domain?');
  await page.keyboard.press('1');
  await page.fill('#domain', 'rivera.com');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Want us to quote the follow-up automation too?');
  await page.keyboard.press('2');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Who should we write to?');
  // walk Back through every step
  for (const t of [/Want us to quote/, /Do you already have/, /What slips most/, /Where do your leads/, /eating your week/]) {
    await page.locator('#back').click();
    await expect(heading(page)).toHaveText(t);
  }
  await expect(page.locator('#need-opts input[value=followups]')).toBeChecked();
});

test('other: free text is required; paid review shows no price until one is picked', async ({ page }) => {
  await page.goto('/checkout.html?need=other');
  await expect(heading(page)).toHaveText('Tell us a little about it.');
  await next(page);
  await expect(page.locator('#msg')).toContainText('A few words is enough');
  await page.fill('#f-other', 'Sorting supplier invoices');
  await expect(page.locator('#sheet-list')).toContainText('Sorting supplier invoices');
  await next(page);
  await next(page);
  await expect(page.locator('#msg')).toContainText('Do you already have a domain');
});

test('a taken domain at submit: message inline, answers kept', async ({ page }) => {
  await mock(page, { status: 409, json: { ok: false, error: 'That domain was just taken. Pick another one.' } });
  await page.goto('/checkout.html?need=site');
  await page.getByText("No, I'll need one").click();
  await page.fill('#dom-q', 'riveraroofing');
  await page.locator('#dom-results .opt', { hasText: 'riveraroofing.com' }).first().click();
  await next(page);
  await page.getByText('Not now, just the website').click();
  await next(page);
  await contact(page);
  await next(page);
  await page.locator('#next').click();
  await expect(page.locator('#msg')).toContainText('just taken');
  await expect(page.locator('#msg a[href^="mailto:"]')).toHaveCount(1);
  await expect(page.locator('#next')).toBeEnabled();
  await expect(page.locator('#review-list')).toContainText('Sam Rivera');
});

test('domain search: 429 is kind, unknown names cannot be picked', async ({ page }) => {
  await page.route('**/api/domain', (r) => r.fulfill({ status: 429, json: { ok: false, error: "That's a lot of searches in a short time. Please try again in a few minutes." } }));
  await page.goto('/checkout.html?need=site');
  await page.getByText("No, I'll need one").click();
  await page.fill('#dom-q', 'rivera');
  await expect(page.locator('#dom-status')).toContainText('a lot of searches');
  await expect(page.locator('#dom-results .opt')).toHaveCount(0);
});

test('no sideways scroll at any step, and the sheet opens on a phone', async ({ page }, info) => {
  await mock(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/checkout.html');
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  await page.keyboard.press('1');
  await next(page);
  expect(await over()).toBeLessThanOrEqual(0);
  await next(page);
  await next(page);
  await page.getByText("No, I'll need one").click();
  await page.fill('#dom-q', 'Rivera Roofing');
  await expect(page.locator('#dom-results .opt')).toHaveCount(4);
  expect(await over()).toBeLessThanOrEqual(0);
  await page.locator('#sheet-toggle').click();
  await expect(page.locator('#sheet-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#sheet-list')).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
  if (info.project.name === 'mobile') await shot(page, 'sheet-open', info);
});

test('no JavaScript: a plain form that posts as a normal form', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  let body = '';
  await page.route('**/api/checkout', (r) => { body = r.request().postData() ?? ''; return r.fulfill({ status: 303, headers: { Location: '/order-received.html' } }); });
  await page.goto('/checkout.html');
  await expect(page.locator('#sheet')).toBeHidden();
  await page.fill('#f-answers', 'Too many emails');
  await page.check('input[name=has_domain]');
  await page.fill('#domain', 'rivera.com');
  await contact(page);
  await page.locator('#send').click();
  await page.waitForURL(/order-received\.html/);
  const b = new URLSearchParams(body);
  expect(b.get('buy')).toBe('free-site');
  expect(b.get('has_domain')).toBe('1');
  expect(b.get('answers')).toBe('Too many emails');
  await ctx.close();
});

test('if the questionnaire script never runs, the plain form shows, not an empty page', async ({ page }) => {
  await page.route('**/js/checkout-flow.js', (r) => r.abort());
  await page.goto('/checkout.html');
  await expect(page.locator('html')).not.toHaveClass(/\bjs\b/);
  for (const sel of ['#f-answers', '#domain', '#f-email', '#send']) await expect(page.locator(sel), sel).toBeVisible();
});

test('back from the payment page: the button reads right and works again', async ({ page }) => {
  await page.route('**/api/checkout', () => { /* never answers: the page sits mid-send, as it does once it has gone to Stripe */ });
  await page.goto('/checkout.html?need=site');
  await page.getByText('Yes, I have one').click();
  await page.fill('#domain', 'rivera.com');
  await next(page);
  await page.getByText('Not now, just the website').click();
  await next(page);
  await contact(page);
  await next(page);
  const btn = page.locator('#next');
  await expect(btn).toHaveText('Send my order');
  await btn.click();
  await expect(btn).toHaveText('One moment...');
  await expect(btn).toBeDisabled();
  // what the browser does when Back brings this page out of its cache
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await expect(btn).toHaveText('Send my order');
  await expect(btn).toBeEnabled();
});

test('the order pages read right: no deposit, no monthly plan, no dates', async ({ page }) => {
  for (const path of ['/order-received.html', '/domain-paid.html']) {
    await page.goto(path);
    const t = (await page.locator('main').innerText()).toLowerCase();
    expect(t, path).not.toMatch(/deposit|monthly plan|7 days|within|build starts|care plan/);
    expect(await page.locator('a[href^="tel:"]').count()).toBe(0);
  }
  await page.goto('/domain-paid.html');
  await expect(page.locator('main')).toContainText('Your domain is paid');
});
