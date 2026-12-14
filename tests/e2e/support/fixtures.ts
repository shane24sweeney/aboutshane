import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type Page, type Request, type TestInfo, test as base } from '@playwright/test';
import { expectedRunningStats } from './running-stats';
import { PDF_FIXTURE, STATUS_FIXTURE, searchFixture } from './search';

export { expect } from '@playwright/test';

/**
 * The local preview has no backend, so serve the content API from the same content/*.json files the
 * real API is built from. Tests can register their own page.route afterwards to override it
 * (later routes take precedence). The running stats are worked out by ./running-stats.ts.
 * OpenStreetMap tiles for the race map get a blank image, so tests don't depend on (or load) OSM.
 * The Metrics page's metrics.json (from GitHub Pages) is served from ./metrics.sample.json.
 * Search, status and the résumé PDF are served by ./search.ts; visitor numbers by ./visitors.sample.json.
 * The daily recordings of tests running are described by ./showcase.sample.json (Metrics) and
 * ./reels.sample.json (How we test). The Test history's index is ./runs.sample.json.
 */
const METRICS = readFileSync(new URL('./metrics.sample.json', import.meta.url), 'utf8');
const RUNS = readFileSync(new URL('./runs.sample.json', import.meta.url), 'utf8');
const VISITORS = readFileSync(new URL('./visitors.sample.json', import.meta.url), 'utf8');
const SHOWCASE = readFileSync(new URL('./showcase.sample.json', import.meta.url), 'utf8');
const REELS = readFileSync(new URL('./reels.sample.json', import.meta.url), 'utf8');
const BLANK_TILE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * Browser code coverage (`npm run test:coverage:browser`). The coverage build counts what runs into
 * window.__coverage__; save it to coverage-browser/ before anything that replaces the page (goto,
 * reload) and when the test ends, so scripts/coverage/merge.mjs can add it to the unit-test coverage.
 * A normal build has no window.__coverage__, so this does nothing.
 */
const COVERAGE_DIR = new URL('../../../coverage-browser/', import.meta.url);

async function saveCoverage(page: Page) {
  if (page.isClosed()) return;
  const coverage = await page.evaluate(() => (window as { __coverage__?: unknown }).__coverage__).catch(() => undefined);
  if (!coverage) return;
  mkdirSync(COVERAGE_DIR, { recursive: true });
  writeFileSync(new URL(`${randomUUID()}.json`, COVERAGE_DIR), JSON.stringify(coverage));
}

function collectCoverage(page: Page) {
  for (const method of ['goto', 'reload'] as const) {
    const original = page[method].bind(page) as (...args: unknown[]) => Promise<unknown>;
    (page as unknown as Record<string, unknown>)[method] = async (...args: unknown[]) => {
      await saveCoverage(page);
      return original(...args);
    };
  }
}

/**
 * Playwright's Firefox driver sometimes misses a page's load events on a busy CI runner: the page
 * has loaded (it even starts its after-load prefetch) but goto waits until the test times out. So
 * in Firefox, goto waits only until the new page is committed, then reads document.readyState from
 * the page itself until it says loaded. Tests still get a fully loaded page, as with waitUntil
 * 'load'. Measured on the whole Firefox suite, 4 workers, 3 repeats, no retries: 6 of 504 timed out
 * waiting for 'load'; none did this way. Rarely the driver loses the navigation altogether (even
 * 'commit'); then every later step waits on it too. firefoxPageThatNavigates handles that.
 */
function waitForLoadByReadyState(page: Page) {
  const original = page.goto.bind(page);
  page.goto = async (url, options) => {
    if (options?.waitUntil && options.waitUntil !== 'load') return original(url, options);
    const response = await original(url, { ...options, waitUntil: 'commit' });
    await page.waitForFunction(() => location.href !== 'about:blank' && document.readyState === 'complete', undefined, {
      timeout: options?.timeout,
    });
    return response;
  };
}

/**
 * The same missed load events stall page.waitForLoadState: 'networkidle' only comes after 'load',
 * so in Firefox it once waited out the whole test (the daily run of 2026-12-13, Responsiveness on
 * Firefox: timed out after 30 s, passed in 2 s on retry). So in Firefox, waitForLoadState reads
 * the page too: 'load' is document.readyState 'complete', and 'networkidle' is that plus
 * Playwright's own rule, no request in flight for 500 ms, counted from the page's request events.
 */
const NETWORK_IDLE_MS = 500;

/**
 * A request the driver never reports as finished would hold 'networkidle' up until the test times
 * out (twice in the daily run of 2026-12-14, Csp and Responsiveness on Firefox; not reproduced
 * locally in 252 runs). After this long it no longer counts as in flight, and the report notes it
 * as a "firefox-stalled-request" annotation, so whether this happens, and to what, stays visible.
 */
const STALLED_REQUEST_MS = 5_000;

function waitForLoadStateByReadyState(page: Page, testInfo: TestInfo) {
  const inFlight = new Map<Request, number>();
  const noted = new Set<Request>();
  let lastChange = Date.now();
  const settle = (request: Request) => {
    inFlight.delete(request);
    lastChange = Date.now();
  };
  page.on('request', (request) => {
    inFlight.set(request, Date.now());
    lastChange = Date.now();
  });
  page.on('requestfinished', settle);
  page.on('requestfailed', settle);

  /** Requests still in flight, leaving out (and noting) any that have stalled. */
  const pending = () => {
    let count = 0;
    for (const [request, since] of inFlight) {
      if (Date.now() - since < STALLED_REQUEST_MS) count++;
      else if (!noted.has(request)) {
        noted.add(request);
        testInfo.annotations.push({ type: 'firefox-stalled-request', description: `${request.method()} ${request.url()}` });
      }
    }
    return count;
  };

  const original = page.waitForLoadState.bind(page);
  page.waitForLoadState = async (state = 'load', options) => {
    if (state === 'domcontentloaded') return original(state, options);
    const started = Date.now();
    await page.waitForFunction(() => document.readyState === 'complete', undefined, { timeout: options?.timeout });
    if (state !== 'networkidle') return;
    while (pending() > 0 || Date.now() - lastChange < NETWORK_IDLE_MS) {
      if (options?.timeout && Date.now() - started > options.timeout) {
        throw new Error(`waitForLoadState('networkidle'): ${pending()} requests still in flight after ${options.timeout} ms`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
}

/** Serves the site's APIs and outside resources from local files (see the comment at the top). */
export async function mockSiteApis(page: Page) {
  await page.route(/\/api\/content\/([a-z]+)$/, (route) => {
    const name = /\/api\/content\/([a-z]+)$/.exec(route.request().url())?.[1] ?? '';
    try {
      const body = readFileSync(new URL(`../../../content/${name}.json`, import.meta.url), 'utf8');
      return route.fulfill({ contentType: 'application/json', body });
    } catch {
      return route.fulfill({ status: 404, json: { error: 'request_rejected' } });
    }
  });
  await page.route('**/api/content/running/stats', (route) => route.fulfill({ json: expectedRunningStats() }));
  await page.route('https://shane24sweeney.github.io/aboutshane/metrics.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: METRICS }),
  );
  // The Test history: the sample index, and the sample metrics as each kept day's full figures.
  await page.route('https://shane24sweeney.github.io/aboutshane/runs/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    if (file === 'index.json') return route.fulfill({ contentType: 'application/json', body: RUNS });
    const kept = (JSON.parse(RUNS) as { runs: { date: string; detail: boolean }[] }).runs.some((run) => run.detail && `${run.date}.json` === file);
    return kept ? route.fulfill({ contentType: 'application/json', body: METRICS }) : route.fulfill({ status: 404, body: '' });
  });
  await page.route('**/api/search?**', (route) => {
    const q = (new URL(route.request().url()).searchParams.get('q') ?? '').trim();
    return q.length < 2 || q.length > 100
      ? route.fulfill({ status: 400, json: { error: 'invalid_query' } })
      : route.fulfill({ json: searchFixture(q) });
  });
  await page.route('**/api/visitors', (route) => route.fulfill({ contentType: 'application/json', body: VISITORS }));
  await page.route('**/api/status', (route) => route.fulfill({ json: STATUS_FIXTURE }));
  await page.route('**/api/resume.pdf', (route) =>
    route.fulfill({
      body: PDF_FIXTURE,
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="Shane-James-Sweeney-Resume.pdf"' },
    }),
  );
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ contentType: 'image/png', body: BLANK_TILE }));
  // The recordings of tests running: the sample manifests, a blank poster for any .jpg, and no video.
  await page.route('https://shane24sweeney.github.io/aboutshane/showcase/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    if (file === 'showcase.json') return route.fulfill({ contentType: 'application/json', body: SHOWCASE });
    if (file === 'reels.json') return route.fulfill({ contentType: 'application/json', body: REELS });
    if (file?.endsWith('.jpg')) return route.fulfill({ contentType: 'image/png', body: BLANK_TILE });
    return route.fulfill({ status: 404, body: '' });
  });
}

/**
 * The navigations Firefox's driver loses (see above) have all been a new page's first one: goto
 * never even commits, and the page stays stuck on it. So before a Firefox test starts, its page
 * makes one small navigation (robots.txt). If that one is lost, the page is swapped for a fresh one
 * and the test runs there, instead of timing out and passing only on CI's retry. Each swap is noted
 * in the report as a "firefox-lost-navigation" annotation, so how often it happens stays visible.
 * On CI it is common: a third to a half of new pages lose that first navigation (68, 100 and 94 of
 * 189 Firefox tests in the runs of 2026-12-13 and 14), a fresh page about 1 in 20. Three tries ran
 * out about once a run, so there are five.
 */
const FIREFOX_NAVIGATION_TRIES = 5;
async function firefoxPageThatNavigates(page: Page, baseURL: string, testInfo: TestInfo): Promise<Page> {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(new URL('/robots.txt', baseURL).href, { waitUntil: 'commit', timeout: 5_000 });
      return page;
    } catch (error) {
      if (attempt === FIREFOX_NAVIGATION_TRIES) throw error;
      testInfo.annotations.push({ type: 'firefox-lost-navigation', description: `fresh page, attempt ${attempt + 1}` });
      const fresh = await page.context().newPage();
      await page.close().catch(() => {});
      page = fresh;
    }
  }
}

export const test = base.extend({
  page: async ({ page: first, browserName, baseURL }, use, testInfo) => {
    const page = browserName === 'firefox' && baseURL ? await firefoxPageThatNavigates(first, baseURL, testInfo) : first;
    if (browserName === 'firefox') {
      waitForLoadByReadyState(page);
      waitForLoadStateByReadyState(page, testInfo);
    }
    // Headed Firefox on CI's virtual display (HEADED_FIREFOX, for WebGL) has a real pointer, resting
    // mid-screen. Whatever renders under it is hovered: a carousel pauses, a search result becomes the
    // chosen one. Park it in the corner, as a headless browser's pointer is.
    if (process.env.HEADED_FIREFOX && browserName === 'firefox') await page.mouse.move(0, 0);
    await mockSiteApis(page);
    if (process.env.COVERAGE === '1') collectCoverage(page);
    await use(page);
    if (process.env.COVERAGE === '1') await saveCoverage(page);
  },
});
