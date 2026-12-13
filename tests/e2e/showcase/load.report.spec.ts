import { expect, test } from '@playwright/test';
import { recordReel, serveDirectory } from './recorder';

// The load reel, for the top of the test pyramid. The load test (JMeter, tests/jmeter) runs in a
// terminal, so this films the HTML dashboard JMeter builds from that morning's run against the live
// site, linked from the daily report. Recorded by the daily report job once it has built the report
// (REPORT_SITE, default "site"); see .github/workflows/production-smoke.yml.

const PORT = 8765;

const TITLES = ['today’s load test, in the daily report', 'every user action, timed under load', 'response times over the run'];

const reel = recordReel({
  slug: 'load',
  title: 'Load test (JMeter)',
  about:
    'A crowd of simulated visitors on the live site, each pressing every button. JMeter’s own dashboard from this morning’s run: how many requests, how fast, and whether any failed.',
  titles: TITLES,
  context: { baseURL: `http://localhost:${PORT}` },
  mocks: false,
});

let server: Awaited<ReturnType<typeof serveDirectory>>;
test.beforeAll(async () => {
  server = await serveDirectory(process.env.REPORT_SITE ?? 'site', PORT);
});
test.afterAll(() => server.close());

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/');
  const link = page.getByRole('link', { name: /Load test dashboard/ });
  await link.scrollIntoViewIfNeeded();
  await expect(link).toBeVisible();
  await page.waitForTimeout(800);
  await link.click();
  await expect(page).toHaveTitle('Apache JMeter Dashboard');
  await expect(page.locator('#apdexTable')).toBeVisible();
  await reel.poster();
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  const statistics = page.locator('#statisticsTable');
  // JMeter fills the table from its data once the page has loaded: a Total row, then one per action.
  await expect(statistics.getByText('Total', { exact: true }).first()).toBeAttached();
  await expect(statistics.locator('tbody tr').nth(1)).toBeAttached();
  await statistics.evaluate((table) => table.scrollIntoView({ block: 'start' }));
  for (let i = 0; i < 3; i += 1) {
    await page.waitForTimeout(700);
    await page.mouse.wheel(0, 300);
  }
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.goto('/jmeter/content/pages/OverTime.html');
  const chart = page.locator('#flotResponseTimesOverTime');
  await expect(chart.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(1500);
});
