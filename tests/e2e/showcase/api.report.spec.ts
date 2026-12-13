import { expect, test } from '@playwright/test';
import { recordReel, serveDirectory } from './recorder';

// The API reel, for the "Unit and API" base of the test pyramid. The API's tests (JUnit, MockMvc) run
// in a terminal, so this films what they produce: today's results in the daily report, and JaCoCo's
// coverage report showing which lines of the API's code they ran. Recorded by the daily report job
// once it has built the report (REPORT_SITE, default "site"); see .github/workflows/production-smoke.yml.

const PORT = 8765;

const TITLES = ['every API test passed in today’s run', 'the API’s code coverage, package by package', 'the search code, line by line: green lines ran in a test'];

const reel = recordReel({
  slug: 'api',
  title: 'API tests (JUnit)',
  about:
    'The API’s classes and endpoints, tested on every change. Their results in today’s report, then the coverage report: each line of the API’s code, green where a test ran it.',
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
  const results = page.getByRole('img', { name: /^API tests: \d+ passed, 0 failed/ });
  await results.scrollIntoViewIfNeeded();
  await expect(results).toBeVisible();
  await reel.poster();
  await page.waitForTimeout(1000);
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  const link = page.getByRole('link', { name: /API coverage report/ });
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'contact-api' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Total' })).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByRole('link', { name: 'com.aboutshane.contactapi.search', exact: true }).click();
  await expect(page.getByRole('link', { name: 'SearchService', exact: true })).toBeVisible();
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.getByRole('link', { name: 'SearchService', exact: true }).click();
  await page.getByRole('link', { name: 'toResult(SearchService.Document, List)' }).click();
  // JaCoCo marks each line: fc (fully covered, green), pc (partly, yellow), nc (not run, red).
  await expect(page.locator('pre.source span.fc').first()).toBeVisible();
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(1500);
});
