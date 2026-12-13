import { expect, test } from '../support/fixtures';
import runs from '../support/runs.sample.json' with { type: 'json' };
import { and, given, then, when } from '../support/steps';

// Test history: every daily run kept, from ../support/runs.sample.json (served by ../support/fixtures.ts,
// with metrics.sample.json as each kept day's figures).

test.describe('test history', () => {
  test('lists every day kept, and opens a past day’s figures on How we test', async ({ page }) => {
    await given('the visitor is on the quality dashboard', () => page.goto('/metrics'));
    await when('they follow the link to every day’s results', () => page.getByRole('link', { name: /Every day’s results, kept for good/ }).click());
    await then('Test history lists each day, newest first, with its evidence', async () => {
      await expect(page.getByRole('heading', { level: 1, name: 'Test history' })).toBeVisible();
      const days = page.getByRole('table').getByRole('rowheader');
      await expect(days).toHaveText(['Sun, Dec 13, 2026', 'Sat, Dec 12, 2026', 'Fri, Dec 11, 2026', 'Thu, Dec 10, 2026']);
      await expect(page.locator('#run-2026-12-11')).toContainText('147');
      await expect(page.getByRole('link', { name: 'Run and reports' }).first()).toHaveAttribute('href', runs.runs[0]!.run!);
    });
    await when('they open the figures of Dec 12', () => page.locator('#run-2026-12-12').getByRole('link', { name: 'That day’s figures' }).click());
    await then('How we test shows that day, and says so', async () => {
      await expect(page).toHaveURL(/\/how-we-test\?date=2026-12-12$/);
      await expect(page.getByRole('status')).toContainText('Showing the results of Sat, Dec 12, 2026');
      await expect(page.getByRole('heading', { level: 3, name: 'That day’s grid' })).toBeVisible();
    });
    await and('its link back to the Test history marks that day', async () => {
      await page.getByRole('status').getByRole('link', { name: 'Test history' }).click();
      await expect(page).toHaveURL(/\/test-history#run-2026-12-12$/);
      await expect(page.locator('#run-2026-12-12')).toBeInViewport();
    });
  });

  test('explains itself when the history can’t be loaded', { tag: '@negative' }, async ({ page }) => {
    await given('the history is missing', () => page.route('**/aboutshane/runs/index.json', (route) => route.fulfill({ status: 404 })));
    await when('the visitor opens Test history', () => page.goto('/test-history'));
    await then('it says so, and points to today’s dashboard', async () => {
      await expect(page.getByText(/The test history could not be loaded/)).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
    });
  });
});
