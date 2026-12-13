import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The security reel: hostile input shown as plain text, and script injected into the page blocked.

const TITLES = [
  'script hidden in visitor data is shown as text and never runs',
  'script injected into the page is blocked by the security policy',
  'the contact form refuses a message that is too long',
];

const reel = recordReel({
  slug: 'security',
  title: 'Security and bad input',
  about: 'What an attacker or a careless visitor might send: script in data, script injected into the page, and oversized input.',
  titles: TITLES,
});

const PAYLOAD = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.addInitScript(() => ((window as unknown as { __xss: number }).__xss = 0));
  const hostile = JSON.parse(readFileSync(new URL('../support/visitors.sample.json', import.meta.url), 'utf8'));
  hostile.countries[1].name = `xss-probe ${PAYLOAD}`;
  await page.route('**/api/visitors', (route) => route.fulfill({ json: hostile }));
  await page.goto('/analytics');
  await expect(page.getByText(`xss-probe ${PAYLOAD}`).first()).toBeVisible();
  await reel.poster();
  await page.getByText(`xss-probe ${PAYLOAD}`).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as unknown as { __xss: number }).__xss)).toBe(0);
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  const blocked = await page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const seen: string[] = [];
        document.addEventListener('securitypolicyviolation', (e) => seen.push(e.violatedDirective));
        (window as unknown as { __pwned: number }).__pwned = 0;
        const inline = document.createElement('script');
        inline.textContent = 'window.__pwned = 1';
        document.body.append(inline);
        setTimeout(() => resolve(seen), 500);
      }),
  );
  expect(blocked.some((d) => d.startsWith('script-src'))).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { __pwned: number }).__pwned)).toBe(0);
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.goto('/contact');
  const name = page.getByLabel('Name');
  await name.fill('x'.repeat(500));
  const max = Number(await name.getAttribute('maxlength'));
  expect(max).toBeGreaterThan(0);
  expect((await name.inputValue()).length).toBe(max);
});
