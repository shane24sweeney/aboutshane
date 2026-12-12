import { devices, expect, test } from '@playwright/test';
import { groupLink } from '../support/navigate';
import { recordReel } from './recorder';

// The iPhone reel, in WebKit (Safari's engine) with an iPhone's screen, touch and user agent.

const TITLES = [
  'the bottom bar opens every section with a tap',
  'a résumé role opens with a tap and fits the screen',
  'the contact form brings up the e-mail keyboard and autofill',
];

const reel = recordReel({
  slug: 'iphone',
  title: 'On an iPhone',
  about: 'The same site in Safari’s engine on an iPhone-sized touch screen: the bottom tab bar, taps and the phone keyboard.',
  titles: TITLES,
  context: { ...devices['iPhone 15'] },
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
  await reel.poster();
  for (const [group, heading] of [
    ['Experience', 'Professional Experience'],
    ['Projects', 'Quality dashboard'],
    ['About', 'About Shane'],
    ['Contact', 'Send me a message.'],
  ] as const) {
    await groupLink(page, group).tap();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.goto('/resume');
  const role = page.getByRole('button', { name: /Ameritas/i });
  await role.scrollIntoViewIfNeeded();
  await role.tap();
  await expect(role).toHaveAttribute('aria-expanded', 'true');
  const highlights = page.locator('.accordion-collapse.show');
  await expect(highlights).toBeVisible();
  const box = (await highlights.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(await page.evaluate(() => window.innerWidth));
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.goto('/contact');
  await page.getByLabel('Name').tap();
  await expect(page.getByLabel('Name')).toHaveAttribute('autocomplete', 'name');
  await page.getByLabel('E-mail').tap();
  await expect(page.getByLabel('E-mail')).toHaveAttribute('type', 'email');
  await expect(page.getByLabel('E-mail')).toHaveAttribute('autocomplete', 'email');
  await page.getByLabel('E-mail').pressSequentially('jane@example.com', { delay: 40 });
});
