import { expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The Heavy Pill reel: the dashboard's polluting-test search, stepped through from the first run
// to the culprit. 32 tests, test 23 leaves state behind; each run is a group of earlier tests and
// then the victim, and every run halves the suspects.

const TITLES = [
  'the search starts with all 32 earlier tests under suspicion',
  'each run halves the suspects, until the polluter is found in 8 runs',
];

const reel = recordReel({
  slug: 'heavy-pill',
  title: 'Finding a polluting test',
  about: 'The Heavy Pill method on the dashboard, run by run: each run tries half the suspects before the victim, until one test is left.',
  titles: TITLES,
});

const section = () => reel.page().getByRole('region', { name: 'Finding a polluting test: the Heavy Pill method' });
const step = () => reel.page().getByTestId('polluter-step');

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/metrics');
  // The section's heading at the top of the frame, its 3D view below.
  await section().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  // Start over also stops it playing by itself, so each click below decides the step.
  await section().getByRole('button', { name: 'Start over' }).click();
  await expect(step()).toContainText('Run 1 of 8: tests 1–16, then the victim');
  await expect(section().getByTestId('polluter-search-3d').locator('canvas')).toBeVisible();
  await reel.poster();
  await page.waitForTimeout(1500);
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  for (let run = 2; run <= 8; run += 1) {
    await section().getByRole('button', { name: 'Next' }).click();
    await expect(step()).toContainText(`Run ${run} of 8`);
    // Long enough to read the step and watch the boxes change colour.
    await page.waitForTimeout(1400);
  }
  await section().getByRole('button', { name: 'Next' }).click();
  await expect(step()).toContainText('Found it: test 23, in 8 runs');
  await expect(section().getByRole('button', { name: 'Next' })).toBeDisabled();
  await page.waitForTimeout(1500);
});
