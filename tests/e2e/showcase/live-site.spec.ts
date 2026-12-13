import { expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The live-site reel, for the test pyramid's "Live site" layer: read-only checks against the real
// selenium-automation.com and its API, as the daily smoke tests do (tests/e2e/smoke). Nothing is
// mocked. Analytics stay off: the site leaves them out for automated browsers (navigator.webdriver).

const LIVE = 'https://selenium-automation.com';

const TITLES = [
  'the live home page opens over HTTPS, with its security headers',
  'the live API is up, and the status badge says so',
  'search on the live site finds the résumé and opens it',
];

const reel = recordReel({
  slug: 'live-site',
  title: 'The live site',
  about: 'Read-only checks against the real site and its API, run after every deploy and each morning: what a visitor gets today.',
  titles: TITLES,
  context: { baseURL: LIVE },
  mocks: false,
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  const response = await page.goto('/home');
  expect(response?.url()).toMatch(/^https:\/\//);
  expect(response?.headers()['strict-transport-security']).toContain('max-age=');
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await reel.poster();
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  const badge = page.getByRole('link', { name: /^All systems normal · Daily tests: / });
  await badge.scrollIntoViewIfNeeded();
  await expect(badge).toBeVisible();
  await page.waitForTimeout(800);
  await badge.click();
  await expect(page).toHaveURL('/metrics');
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  const box = page.getByRole('combobox', { name: 'Search the site' });
  const results = page.getByRole('listbox', { name: 'Search results' }).getByRole('option');
  await box.pressSequentially('appium', { delay: 120 });
  await expect(results.filter({ hasText: 'Resume' }).first()).toBeVisible();
  await page.waitForTimeout(800);
  await results.filter({ hasText: 'Resume' }).first().click();
  await expect(page).toHaveURL('/resume');
});
