import type { Metrics, Status } from '../api/metrics';

// The How we test page's ideas, worked out from the daily report (metrics.json) where they can be.

/** Where a test file lives on GitHub, for "see the test" links. */
export const SOURCE = 'https://github.com/shane24sweeney/aboutshane/blob/master/';

// ---- Relativity: the same rules in every frame -----------------------------------------------

/** The screens frame in words, for before today's report has loaded (or if it lists no devices). */
const SCREENS = 'Desktops, tablets and phones; mouse, touch and keyboard';

/** The kinds of "frame" the site is tested in, and what changes from one to the next. */
export const FRAMES: { name: string; examples: string; reel?: string; counted?: true }[] = [
  { name: 'Browser engine', examples: 'Chrome and Edge (Chromium), Safari (WebKit), Firefox (Gecko)', reel: 'firefox' },
  // `counted`: the page puts today's numbers of tablets and phones in, from the daily report.
  { name: 'Screen and input', examples: SCREENS, reel: 'iphone', counted: true },
  { name: 'Time', examples: 'A CPU four times slower, a time zone ten hours behind UTC, frozen and fast-forwarded clocks', reel: 'time' },
  { name: 'Network and state', examples: 'The API down or slow, a visitor saving data, the live site rather than a local build' },
  { name: 'The person', examples: 'Keyboard only, reduced motion, screen readers (checked with axe)', reel: 'accessibility' },
];

/** What kind of screen a device in the daily report is, from the names scripts/test-report/build.mjs gives them. */
export function screenKind(device: string): 'desktop' | 'tablet' | 'phone' {
  if (/iPad|tablet/i.test(device)) return 'tablet';
  if (/^Desktop\b|^Google Chrome$|^Microsoft Edge$|^Firefox$|^Safari \(macOS\)$/.test(device)) return 'desktop';
  return 'phone';
}

/** The "Screen and input" frame, counted from the devices the daily run tested, so it always matches the grid. */
export function screensTested(devices: Metrics['devices']): string {
  const count = { desktop: 0, tablet: 0, phone: 0 };
  for (const { device } of devices) count[screenKind(device)] += 1;
  const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const kinds = [
    count.desktop > 0 && 'Desktop',
    count.tablet > 0 && many(count.tablet, 'tablet'),
    count.phone > 0 && many(count.phone, 'phone'),
  ].filter((kind): kind is string => Boolean(kind));
  const last = kinds.pop();
  if (!last) return SCREENS;
  const list = kinds.length > 0 ? `${kinds.join(', ')} and ${last}` : last;
  return `${list}; mouse, touch and keyboard`;
}

/** The rules that must hold in every frame. */
export const INVARIANTS = [
  'Every page loads, with its heading, and never stays on a spinner',
  'Nothing jumps around while it loads, and nothing scrolls sideways',
  'Every link and tab goes where it says',
  'No errors in the browser console',
  'Usable with a keyboard alone, and with no serious WCAG problems',
  'Data from outside (visitors, search, the report) is shown as text, never run as code',
  'Dates and numbers read the same wherever the visitor is',
];

export type CellResult = Status | 'none';

export interface Matrix {
  rows: string[];
  columns: string[];
  /** cells[row][column] */
  cells: { result: CellResult; passed: number; failed: number; flaky: number }[][];
  /** Rule areas that held in every frame they were checked in. */
  holding: number;
  /** Frame-and-area pairs that were checked. */
  checked: number;
}

/** The daily grid (test areas × devices and runs) read as rules × frames. */
export function framesMatrix(grid: Metrics['grid']): Matrix {
  const cells = grid.rows.map((_, r) =>
    grid.columns.map((__, c) => {
      const cell = grid.cells[`${r}|${c}`];
      const passed = cell?.passed ?? 0;
      const failed = cell?.failed ?? 0;
      const flaky = cell?.flaky ?? 0;
      const result: CellResult = failed ? 'failed' : flaky ? 'flaky' : passed ? 'passed' : 'none';
      return { result, passed, failed, flaky };
    }),
  );
  return {
    rows: grid.rows.map((row) => row.name),
    columns: grid.columns.map((column) => column.name),
    cells,
    holding: cells.filter((row) => row.some((cell) => cell.result !== 'none') && row.every((cell) => cell.result !== 'failed')).length,
    checked: cells.flat().filter((cell) => cell.result !== 'none').length,
  };
}

// ---- Time dilation: tests that bend time ---------------------------------------------------------

export const TIME_TESTS: { how: string; what: string; file: string }[] = [
  {
    how: 'Slowed down',
    what: 'Every page opened on a CPU four times slower, where the background prefetch overlaps the first page. It once left the spinner up for good.',
    file: 'tests/e2e/regression/responsiveness.spec.ts',
  },
  {
    how: 'Moved to another time zone',
    what: 'A visitor in Honolulu (UTC−10) still sees each race on the day it was run, not the day before.',
    file: 'tests/e2e/regression/running.spec.ts',
  },
  {
    how: 'Frozen, then fast-forwarded',
    what: 'The carousels’ 4.5-second autoplay, and its stopping for good once touched, checked in milliseconds on a fake clock.',
    file: 'tests/e2e/regression/carousel.spec.ts',
  },
  {
    how: 'Stepped through by hand',
    what: 'The Heavy Pill animation’s autoplay, one step at a time on a fake clock.',
    file: 'tests/e2e/regression/metrics.spec.ts',
  },
  {
    how: 'A clock the test moves',
    what: 'The API keeps the daily report and visitor numbers for ten minutes: the test moves its clock nine minutes, then two more.',
    file: 'backend/src/test/java/com/aboutshane/contactapi/status/QualityReportTest.java',
  },
];

// ---- Brownian motion: reading flakiness as a rate ------------------------------------------------

/**
 * The 95% Wilson score interval for k events in n trials: the range the true rate most likely lies
 * in. Unlike k / n alone it stays sensible at 0 events (0 of 3,000 is "at most about 0.1%", not
 * "never").
 */
export function wilson(k: number, n: number, z = 1.96): { low: number; high: number } {
  if (n <= 0) return { low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** Today's end-to-end runs: how many tests, how many passed only on a retry, and where. */
export function flakeToday(metrics: Metrics) {
  const suites = [metrics.qa.regression, metrics.qa.smoke].filter((s) => s !== null);
  const total = suites.reduce((sum, s) => sum + s.total, 0);
  const flaky = suites.reduce((sum, s) => sum + (s.totals.flaky ?? 0), 0);
  const devices = metrics.devices
    .map(({ device, regression, smoke }) => ({ device, flaky: (regression?.flaky ?? 0) + (smoke?.flaky ?? 0) }))
    .filter((d) => d.flaky > 0);
  return { total, flaky, devices, ...wilson(flaky, total) };
}

/** "0.12%" with enough digits to tell small rates apart. */
export const percent = (rate: number) => `${(rate * 100).toFixed(rate < 0.01 ? 2 : 1)}%`;

// ---- The test automation pyramid -----------------------------------------------------------------

export interface PyramidLayer {
  name: string;
  what: string;
  /** Distinct tests (each counted once), or null when today's report doesn't say. */
  tests: number | null;
  /** Times they ran today: on every device, for the end-to-end layers. */
  runs: number | null;
  devices?: number;
  /** Its recordings on the page (reels.json slugs), each with the link's words. */
  reels: { slug: string; label: string }[];
}

/**
 * Today's tests as a pyramid, top first: few slow tests that see the whole system at the top, many
 * fast and focused ones at the base. The JUnit suite includes API-level tests (MockMvc) alongside
 * pure unit tests, so the base counts both as "unit and API".
 */
export function pyramid(metrics: Metrics): { layers: PyramidLayer[]; holds: boolean | null } {
  const { ui, api } = metrics.development;
  const { regression, smoke, load } = metrics.qa;
  const base = ui && api ? ui.total + api.total : (ui?.total ?? api?.total ?? null);
  const layers: PyramidLayer[] = [
    {
      name: 'Load',
      what: 'A crowd of simulated visitors on the live site (JMeter): each user action, timed',
      tests: load ? load.actions.length : null,
      runs: load ? load.samples : null,
      reels: [{ slug: 'load', label: 'Watch it' }],
    },
    {
      name: 'Live site',
      what: 'Read-only checks against the real site and API after every deploy and every day',
      tests: smoke?.distinct ?? null,
      runs: smoke?.total ?? null,
      devices: smoke?.devices,
      reels: [{ slug: 'live-site', label: 'Watch it' }],
    },
    {
      name: 'End to end',
      what: 'A real browser drives the built site like a visitor (Playwright), on every browser and device',
      tests: regression?.distinct ?? null,
      runs: regression?.total ?? null,
      devices: regression?.devices,
      reels: [{ slug: 'showcase', label: 'Watch it' }],
    },
    {
      name: 'Unit and API',
      what: 'Components, hooks and functions (Vitest), and the API’s classes and endpoints (JUnit, MockMvc)',
      tests: base,
      runs: base,
      reels: [
        { slug: 'unit', label: 'Watch the unit tests' },
        { slug: 'api', label: 'Watch the API tests' },
      ],
    },
  ];
  // A pyramid when each layer has no more distinct tests than the one below it (load aside: it is
  // a different kind of test, counted in actions).
  const counts = layers.slice(1).map((layer) => layer.tests);
  const holds = counts.some((n) => n === null) ? null : counts.every((n, i) => i === counts.length - 1 || n! <= counts[i + 1]!);
  return { layers, holds };
}

// ---- TMMi self-assessment ----------------------------------------------------------------------

export type Rating = 'In place' | 'Largely' | 'Partly' | 'Not yet' | 'Not applicable';

/**
 * TMMi's process areas, level by level, rated against what this project does. A self-assessment,
 * not an accredited TMMi appraisal: ratings are judgments, and each names its evidence.
 */
export const TMMI: { level: number; name: string; areas: { area: string; rating: Rating; evidence: string }[] }[] = [
  {
    level: 2,
    name: 'Managed',
    areas: [
      { area: 'Test policy and strategy', rating: 'Largely', evidence: 'The testing guide (docs/testing.md) and this page set out what is tested, where and why; there is no separate signed-off policy.' },
      { area: 'Test planning', rating: 'Partly', evidence: 'Each change plans its tests in its pull request; there are no written test plans or risk registers.' },
      { area: 'Test monitoring and control', rating: 'In place', evidence: 'Four required CI checks block a merge; the daily report and email track every suite and flag failures.' },
      { area: 'Test design and execution', rating: 'In place', evidence: 'Given/When/Then steps, @negative and @security tags, and every test automated and run on each change.' },
      { area: 'Test environment', rating: 'In place', evidence: 'A production build with mocked APIs, 23 emulated browsers and devices, and the live site, all set up by code.' },
    ],
  },
  {
    level: 3,
    name: 'Defined',
    areas: [
      { area: 'Test organization', rating: 'Not applicable', evidence: 'A one-person project: there is no separate test group to organise.' },
      { area: 'Test training program', rating: 'Not applicable', evidence: 'As above; the guides in the repository stand in for training.' },
      { area: 'Test lifecycle and integration', rating: 'In place', evidence: 'Tests are written in the same pull request as the code, and branch protection runs them before every merge.' },
      { area: 'Non-functional testing', rating: 'In place', evidence: 'Accessibility (axe, WCAG 2.1 AA), security (CSP, cross-site scripting), load (JMeter), layout stability and responsiveness.' },
      { area: 'Peer reviews', rating: 'Partly', evidence: 'Every change goes through a pull request, but reviews are mostly automated checks rather than a second person.' },
    ],
  },
  {
    level: 4,
    name: 'Measured',
    areas: [
      { area: 'Test measurement', rating: 'Largely', evidence: 'Daily pass rates, code coverage, flaky rates with error margins, load timings and history, published as metrics.json.' },
      { area: 'Product quality evaluation', rating: 'Partly', evidence: 'Quality is measured daily, but few targets are set: the API’s 95% coverage gate is the main written one.' },
      { area: 'Advanced reviews', rating: 'Not yet', evidence: 'No measured review process.' },
    ],
  },
  {
    level: 5,
    name: 'Optimization',
    areas: [
      { area: 'Defect prevention', rating: 'Partly', evidence: 'Each root cause found gets a test that recreates it (the loading-spinner race, Firefox’s lost page loads); the polluter finder.' },
      { area: 'Quality control', rating: 'Partly', evidence: 'Flakiness is read statistically (Wilson intervals), without control charts or limits.' },
      { area: 'Test process optimization', rating: 'Partly', evidence: 'Shards, skips and flaky tests are tuned from measurements, but not in a formal improvement cycle.' },
    ],
  },
];
