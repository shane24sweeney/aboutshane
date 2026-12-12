import { devices, expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The Android reel, in Chromium with a Pixel's screen, touch and user agent.

const TITLES = [
  'no page is wider than the screen',
  'the race history scrolls and lists every race',
  'site search fits the screen without covering the tabs',
];

const reel = recordReel({
  slug: 'android',
  title: 'On an Android phone',
  about: 'Chrome on a Pixel-sized touch screen: nothing scrolls sideways, long tables still read well, and search fits the screen.',
  titles: TITLES,
  context: { ...devices['Pixel 7'] },
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  for (const [path, heading] of [
    ['/home', 'Shane James Sweeney'],
    ['/resume', 'Professional Experience'],
    ['/metrics', 'Quality dashboard'],
    ['/contact', 'Send me a message.'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    if (path === '/home') await reel.poster();
    await page.waitForTimeout(600);
    const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
    expect(scrollWidth, `${path} is no wider than the screen`).toBeLessThanOrEqual(innerWidth);
  }
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.goto('/running');
  const rows = page.getByRole('table', { name: 'Race results' }).locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(1);
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  const box = page.getByRole('combobox', { name: 'Search the site' });
  const nav = (await page.getByRole('navigation', { name: 'Primary navigation' }).boundingBox())!;
  const search = (await box.boundingBox())!;
  expect(search.y + search.height, 'the search box sits above the bottom tab bar').toBeLessThanOrEqual(nav.y);
  await box.tap();
  await box.pressSequentially('appium', { delay: 100 });
  const list = page.getByRole('listbox', { name: 'Search results' });
  await expect(list).toBeVisible();
  const bounds = (await list.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
});
