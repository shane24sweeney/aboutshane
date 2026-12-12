import { expect, test } from '@playwright/test';
import { groupLink, subTab } from '../support/navigate';
import { recordReel } from './recorder';

// The cross-browser reel, in Firefox: a different engine from Chrome's and Safari's.

const TITLES = [
  'every section opens in Firefox',
  'the quality dashboard draws its 3D chart in Firefox',
  'the site analytics globe draws in Firefox',
];

const reel = recordReel({
  slug: 'firefox',
  title: 'In Firefox',
  about: 'Firefox draws pages with its own engine, so the same checks run there too, including the 3D charts.',
  titles: TITLES,
  realReport: true,
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
  await reel.poster();
  for (const [group, heading] of [
    ['Experience', 'Professional Experience'],
    ['About', 'About Shane'],
    ['Contact', 'Send me a message.'],
  ] as const) {
    await groupLink(page, group).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await groupLink(page, 'Projects').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Quality dashboard' })).toBeVisible();
  await expect(page.getByTestId('test-grid-3d').locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await subTab(page, 'Projects', 'Site analytics').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Site analytics' })).toBeVisible();
  await expect(page.getByTestId('visitor-globe').locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
});
