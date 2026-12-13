import { type ChildProcess, spawn } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The unit-test reel, for the base of the test pyramid: the real UI unit tests (tests/unit) running
// in Vitest's own dashboard (`vitest --ui`), started here for the recording.

const PORT = 51204;
const DASHBOARD = `http://localhost:${PORT}/__vitest__/`;

const TITLES = [
  'every unit test file is listed, with its result',
  'all the unit tests run again, and every one passes',
  'the polluter finder’s tests, found and opened',
];

const reel = recordReel({
  slug: 'unit',
  title: 'Unit tests (Vitest)',
  about:
    'The base of the pyramid: the site’s components, hooks and functions tested on their own, in milliseconds, in Vitest’s own dashboard.',
  titles: TITLES,
});

let vitest: ChildProcess;
// Starting the dashboard and running every unit test takes longer than a page check.
test.describe.configure({ timeout: 90_000 });

/** The dashboard's totals, e.g. "219 Pass 0 Fail 219 Total", once a run has finished. */
const totals = (page: import('@playwright/test').Page) => page.getByRole('region').filter({ hasText: /Pass/ }).first();

test.beforeAll(async () => {
  // --watch keeps the dashboard's server up after the first run (without a terminal it would exit).
  vitest = spawn('npx', ['vitest', '--ui', '--watch', '--open=false', `--api.port=${PORT}`, '--api.strictPort'], { stdio: 'ignore', detached: true });
  await expect
    .poll(() => fetch(DASHBOARD).then((r) => r.status, () => 0), { timeout: 60_000, message: 'Vitest’s dashboard did not start' })
    .toBe(200);
});

test.afterAll(() => {
  // npx starts vitest as a child: end the whole group.
  if (vitest.pid) process.kill(-vitest.pid);
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto(DASHBOARD);
  await expect(totals(page)).toHaveText(/(\d+) Pass\s*0 Fail\s*\1 Total/, { timeout: 60_000 });
  await reel.poster();
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(800);
  await page.mouse.wheel(0, -600);
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.getByTestId('btn-run-all').click();
  // The run takes a few seconds; the totals count up again as files finish.
  await page.waitForTimeout(1500);
  await expect(page.getByText('RUNNING (0)')).toBeVisible({ timeout: 60_000 });
  await expect(totals(page)).toHaveText(/(\d+) Pass\s*0 Fail\s*\1 Total/);
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.getByPlaceholder(/^Search/).fill('find-polluter on the command line');
  const file = page.locator('[data-testid="explorer-item"][aria-label="tests/unit/findPolluterCli.test.ts"]');
  await expect(file).toBeVisible();
  await expect(page.getByText('PASS (1)')).toBeVisible();
  // Opening the file shows its groups of tests, each passed: every suite the finder supports.
  await file.click();
  for (const group of ['arguments', 'unit tests (Vitest)', 'end-to-end tests (Playwright)', 'API tests (JUnit, through Maven)', 'the real io']) {
    await expect(page.locator(`[data-testid="explorer-item"][aria-label="${group}"]`)).toBeVisible();
  }
  await page.waitForTimeout(1500);
});
