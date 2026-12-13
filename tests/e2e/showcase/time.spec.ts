import { expect, test } from '@playwright/test';
import running from '../../../content/running.json' with { type: 'json' };
import { recordReel } from './recorder';

// The time reel ("time dilation"): tests that slow time down, move to another time zone, or fast-
// forward a frozen clock. Chromium only, because slowing the CPU and changing the time zone mid-run
// use the Chrome DevTools Protocol.

const TITLES = [
  'every page still loads at a phone’s CPU speed (4× slower)',
  'race dates stay on the right day in Honolulu (UTC−10)',
  'the carousel moves on after 4.5 seconds on a fast-forwarded clock',
];

const reel = recordReel({
  slug: 'time',
  title: 'Bending time',
  about: 'The same pages with time changed: a CPU four times slower, a time zone ten hours behind UTC, and a clock that is frozen, then fast-forwarded.',
  titles: TITLES,
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (const [path, heading] of [
    ['/home', 'Shane James Sweeney'],
    ['/resume', 'Professional Experience'],
    ['/running', 'Running'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    if (path === '/home') await reel.poster();
    await expect(page.locator('.page-loading')).toHaveCount(0);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.detach();
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Pacific/Honolulu' });
  await page.goto('/running');
  // The newest race's date as written in the content file must be the date shown, not the day before.
  const newest = running.races[0]!.date;
  const expected = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${newest}T00:00:00Z`));
  const cell = page.getByRole('table', { name: 'Race results' }).locator('tbody tr').first().locator('time');
  await cell.scrollIntoViewIfNeeded();
  await expect(cell).toHaveText(expected);
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: '' });
  await cdp.detach();
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.clock.install();
  await page.goto('/testimonials');
  const position = page.locator('.site-carousel-position');
  await expect(position).toHaveText(/^1 of /);
  await page.clock.runFor(4_500);
  await expect(position).toHaveText(/^2 of /);
});
