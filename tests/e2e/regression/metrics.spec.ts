import { expect, test } from '../support/fixtures';
import sample from '../support/metrics.sample.json' with { type: 'json' };
import { hoverABar } from '../support/canvas';
import { and, given, then, when } from '../support/steps';
import { expect3D } from '../support/webgl';

/** The 3D chart's bar colours: passed, failed, flaky, skipped. */
const GRID_BARS = ['#3fb950', '#ff6b6b', '#d29922', '#7d8590'];

// The fixtures serve ./metrics.sample.json in place of the daily report's metrics.json.
test.describe('test metrics page', () => {
  test('shows the verdict, headline numbers and a donut for every suite', async ({ page }) => {
    await given('the visitor opens Metrics', () => page.goto('/metrics'));
    await then('the verdict and summary from the daily report are shown', async () => {
      await expect(page.getByRole('heading', { level: 2, name: sample.headline })).toBeVisible();
      await expect(page.getByText(sample.summary)).toBeVisible();
    });
    await and(`all ${sample.kpis.length} headline numbers are shown`, () =>
      expect(page.getByRole('list', { name: 'Headline numbers' }).getByRole('listitem')).toHaveCount(sample.kpis.length),
    );
    await and('development and QA each have their donuts', async () => {
      for (const name of ['UI unit tests', 'API tests', 'Regression', 'Live site', 'Load (JMeter)']) {
        await expect(page.getByRole('img', { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:`) })).toBeVisible();
      }
    });
  });

  test('draws every test in 3D, and selecting a bar lists its tests', async ({ page }) => {
    // A still chart (no auto-rotate) so a click lands where it was aimed.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const chart = page.getByTestId('test-grid-3d');
    const panel = page.getByRole('region', { name: 'Selected tests' });

    await given('the visitor opens Metrics', () => page.goto('/metrics'));
    await then('the 3D chart is drawn', async () => {
      test.skip(!(await expect3D(page, chart)), 'no WebGL in this browser: the table view test covers selecting');
    });
    await when('they click across the chart until they land on a bar', async () => {
      await chart.locator('canvas').scrollIntoViewIfNeeded();
      const box = (await chart.boundingBox())!;
      // Bars are small, so scan a grid of points across the middle of the chart.
      search: for (let fy = 0.35; fy <= 0.8; fy += 0.05) {
        for (let fx = 0.3; fx <= 0.8; fx += 0.04) {
          await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
          if ((await panel.getByRole('listitem').count()) > 0) break search;
        }
      }
    });
    await then('the panel lists that bar’s individual tests with a link to the full report', async () => {
      await expect(panel.getByRole('listitem').first()).toBeVisible();
      await expect(panel.getByRole('link', { name: 'Open in the full report' })).toHaveAttribute('href', /^https:\/\/shane24sweeney\.github\.io\/aboutshane\//);
    });
  });

  test('hovering a bar shows its numbers; dragging hides them and selects nothing', { tag: '@hover' }, async ({ page, isMobile }) => {
    test.skip(isMobile, 'touch screens have no hover');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const chart = page.getByTestId('test-grid-3d');
    const tip = chart.locator('.grid3d-tip');
    const panel = page.getByRole('region', { name: 'Selected tests' });
    let bar: { x: number; y: number } | null = null;

    await given('the visitor opens Metrics', async () => {
      await page.goto('/metrics');
      test.skip(!(await expect3D(page, chart)), 'no WebGL in this browser, so nothing to hover');
    });
    await when('they rest the pointer on a bar', async () => {
      bar = await hoverABar(page, chart, tip, GRID_BARS);
    });
    await then('a tooltip names the test area and device and counts its results', async () => {
      expect(bar, 'no bar found under the pointer').not.toBeNull();
      await expect(tip).toContainText(' · ');
      await expect(tip).toContainText(/\d+ (passed|failed|flaky|skipped)/);
    });
    await when('they press on the bar and drag the chart round', async () => {
      await page.mouse.down();
      await page.mouse.move(bar!.x + 60, bar!.y + 10, { steps: 5 });
    });
    await then('the tooltip goes while dragging', () => expect(tip).toBeHidden());
    await and('letting go after a drag selects nothing', async () => {
      await page.mouse.up();
      await expect(panel.getByRole('listitem')).toHaveCount(0);
    });
    await when('they move the pointer off the chart', async () => {
      await page.mouse.move(bar!.x, bar!.y);
      await page.mouse.move(1, 1);
    });
    await then('no tooltip is left behind', () => expect(tip).toBeHidden());
  });

  test('the table view selects the same tests from the keyboard', async ({ page }) => {
    const [key, cell] = Object.entries(sample.grid.cells).find(([, c]) => c.failed > 0)!;
    const [r = 0, c = 0] = key.split('|').map(Number);
    const area = sample.grid.rows[r]!.name;
    const panel = page.getByRole('region', { name: 'Selected tests' });

    await given('the visitor opens the table view', async () => {
      await page.goto('/metrics');
      await page.getByText('Table view').click();
    });
    await when(`they choose ${area} on ${sample.grid.columns[c]!.name}, which has a failure`, async () => {
      const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: area, exact: true }) });
      const button = row.getByRole('cell').nth(c).getByRole('button');
      await button.focus();
      await page.keyboard.press('Enter');
    });
    await then('its tests are listed with the failure first', async () => {
      await expect(panel.getByRole('heading', { name: `${area} · ${sample.grid.columns[c]!.name}` })).toBeVisible();
      await expect(panel.getByRole('listitem')).toHaveCount(cell.tests.length);
      await expect(panel.getByRole('listitem').first().getByRole('img', { name: 'failed' })).toBeVisible();
    });
  });

  test('explains, with a link to the report, when the metrics are unavailable', { tag: '@negative' }, async ({ page }) => {
    await given('the daily report is unreachable', () =>
      page.route('https://shane24sweeney.github.io/aboutshane/metrics.json', (route) => route.fulfill({ status: 503 })),
    );
    await when('the visitor opens Metrics', () => page.goto('/metrics'));
    await then('they see why, and a link to the full report', async () => {
      await expect(page.getByRole('alert')).toContainText("Today's metrics couldn't be loaded");
      await expect(page.getByRole('alert').getByRole('link')).toHaveAttribute('href', 'https://shane24sweeney.github.io/aboutshane/');
    });
  });
});

test.describe('test metrics page: cross-site scripting', { tag: ['@security', '@negative'] }, () => {
  test('shows report text as text, never as HTML', async ({ page }) => {
    const payload = '<img src=x onerror="window.__xss=(window.__xss||0)+1">';
    await given('a metrics file whose headline, area names and test names contain script', async () => {
      await page.addInitScript(() => ((window as unknown as { __xss: number }).__xss = 0));
      const metrics = structuredClone(sample);
      metrics.headline = `xss-probe ${payload}`;
      metrics.grid.rows[0]!.name = `xss-probe row ${payload}`;
      const [key] = Object.keys(metrics.grid.cells).filter((k) => k.startsWith('0|'));
      metrics.grid.cells[key as keyof typeof metrics.grid.cells]!.tests = [{ t: `xss-probe test ${payload}`, s: 'failed' }];
      await page.route('https://shane24sweeney.github.io/aboutshane/metrics.json', (route) => route.fulfill({ json: metrics }));
    });
    await when('the visitor opens Metrics and lists the first area’s tests from the table', async () => {
      await page.goto('/metrics');
      // Keyboard, not clicks: with Bootstrap's smooth scrolling a click can land mid-scroll on CI.
      await page.getByText('Table view').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('region', { name: 'Test results by area and device' })).toBeVisible();
      const cell = page.getByRole('region', { name: 'Test results by area and device' }).getByRole('row').nth(1).getByRole('button').first();
      await cell.focus();
      await page.keyboard.press('Enter');
    });
    await then('the payloads are shown literally and never run', async () => {
      await expect(page.getByText(`xss-probe ${payload}`)).toBeVisible();
      await expect(page.getByText(`xss-probe test ${payload}`)).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { __xss: number }).__xss)).toBe(0);
      await expect(page.locator('img[src="x"]')).toHaveCount(0);
    });
    await and('long words wrap instead of making the page scroll sideways', async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  });
});

// The Heavy Pill explainer: 32 tests, test 23 the polluter. Each halving weighs the first half, and
// the second half too when the first passes (frontend/src/content/polluterSearch.ts).
const POLLUTER_RUNS = [
  ['tests 1–16', 'passed'],
  ['tests 17–32', 'failed'],
  ['tests 17–24', 'failed'],
  ['tests 17–20', 'passed'],
  ['tests 21–24', 'failed'],
  ['tests 21–22', 'passed'],
  ['tests 23–24', 'failed'],
  ['test 23', 'failed'],
] as const;

test.describe('polluting-test search (the Heavy Pill method)', () => {
  const section = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Finding a polluting test: the Heavy Pill method' });

  test('steps through every run of the example in 3D and in words, to the polluter', async ({ page }) => {
    // No autoplay with reduced motion, so the visitor's own steps are all that move it.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const step = page.getByTestId('polluter-step');

    await given('the visitor opens Metrics', () => page.goto('/metrics'));
    await then('the explainer is drawn in 3D, or says this browser can’t', () => expect3D(page, section(page).getByTestId('polluter-search-3d')));
    await and('it starts on the first run and explains how this site uses it, for each suite', async () => {
      await expect(step).toContainText(`Run 1 of ${POLLUTER_RUNS.length}: tests 1–16, then the victim`);
      await expect(section(page).getByRole('button', { name: 'Back' })).toBeDisabled();
      await expect(section(page).getByText('npm run find-polluter')).toBeVisible();
      await expect(section(page).locator('.pollute-uses li')).toHaveCount(3);
    });
    for (const [i, [group, victim]] of POLLUTER_RUNS.entries()) {
      await then(`run ${i + 1}: ${group}, then the victim, which ${victim}`, async () => {
        await expect(step).toContainText(`Run ${i + 1} of ${POLLUTER_RUNS.length}: ${group}, then the victim`);
        await expect(step).toContainText(`The victim ${victim}`);
      });
      await when('they press Next', () => section(page).getByRole('button', { name: 'Next' }).click());
    }
    await then('the polluter is named, and there is nothing further', async () => {
      await expect(step).toContainText(`Found it: test 23, in ${POLLUTER_RUNS.length} runs`);
      await expect(section(page).getByRole('button', { name: 'Next' })).toBeDisabled();
    });
    await when('they press Start over', () => section(page).getByRole('button', { name: 'Start over' }).click());
    await then('it is back on the first run', () => expect(step).toContainText('Run 1 of'));
  });

  test('plays by itself for visitors who allow motion, and every run is listed', async ({ page }) => {
    const step = page.getByTestId('polluter-step');
    await given('the visitor opens Metrics', async () => {
      await page.clock.install();
      await page.goto('/metrics');
      await expect(step).toContainText('Run 1 of');
    });
    await when('two seconds pass', () => page.clock.runFor(2_000));
    await then('it has moved to the next run on its own', () => expect(step).toContainText('Run 2 of'));
    await when('they open the list of every run', () => section(page).getByText('Every run in this example').click());
    await then(`it lists all ${POLLUTER_RUNS.length} runs and their results`, async () => {
      const runs = section(page).locator('.pollute-steps li');
      await expect(runs).toHaveCount(POLLUTER_RUNS.length);
      for (const [i, [group, victim]] of POLLUTER_RUNS.entries()) await expect(runs.nth(i)).toHaveText(`${group} → victim ${victim}`);
    });
  });

  test('shows the method’s own code coverage from the daily report', async ({ page }) => {
    await given('the visitor opens Metrics', () => page.goto('/metrics'));
    const figures = section(page).getByLabel('Code coverage of the Heavy Pill method, in the latest daily run');
    await then('statements, branches, functions and lines are each at 100%', async () => {
      await expect(figures.locator('dt')).toHaveText(['Statements', 'Branches', 'Functions', 'Lines']);
      await expect(figures.locator('dd strong')).toHaveText(['100%', '100%', '100%', '100%']);
      await expect(figures.locator('dd').nth(1)).toContainText('140 of 140');
    });
    await and('it says how it is measured and kept there', () => expect(section(page).getByText('npm run test:coverage:heavy-pill')).toBeVisible());
  });
});


test.describe('recording of tests running', () => {
  test('shows the daily recording from GitHub Pages and downloads none of it until played', async ({ page }) => {
    const videoRequests: string[] = [];
    await given('every request for the video is watched', () =>
      page.on('request', (r) => /\/showcase\/[^/]+\.(webm|mp4)$/.test(r.url()) && videoRequests.push(r.url())),
    );
    await when('the visitor opens Metrics and the page settles', async () => {
      await page.goto('/metrics');
      await page.waitForLoadState('networkidle');
    });
    const section = page.getByRole('region', { name: 'Watch the tests run' });
    await then('only its poster is shown, from GitHub Pages, with a play button', async () => {
      await expect(section.locator('img')).toHaveAttribute('src', 'https://shane24sweeney.github.io/aboutshane/showcase/poster.jpg');
      await expect(section.getByRole('button', { name: /Play the recording/ })).toBeVisible();
      await expect(section.locator('video')).toHaveCount(0);
    });
    await and('the tests in it are listed with their results', async () => {
      await expect(section.getByText('5 of 5 passed')).toBeVisible();
      await expect(section.getByRole('listitem')).toHaveCount(5);
    });
    await and('nothing of the video itself was downloaded', () => expect(videoRequests).toEqual([]));
    await when('they press play', () => section.getByRole('button', { name: /Play the recording/ }).click());
    await then('the video from GitHub Pages takes the poster’s place', () =>
      expect(section.locator('video')).toHaveAttribute('src', 'https://shane24sweeney.github.io/aboutshane/showcase/showcase.webm'),
    );
  });
});
