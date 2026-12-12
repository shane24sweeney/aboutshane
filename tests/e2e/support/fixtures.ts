import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { type Page, test as base } from '@playwright/test';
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
 * The Metrics page's daily recording of tests running is described by ./showcase.sample.json.
 */
const METRICS = readFileSync(new URL('./metrics.sample.json', import.meta.url), 'utf8');
const VISITORS = readFileSync(new URL('./visitors.sample.json', import.meta.url), 'utf8');
const SHOWCASE = readFileSync(new URL('./showcase.sample.json', import.meta.url), 'utf8');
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
 * waiting for 'load'; none did this way. If even 'commit' hasn't come after 10 s but a new document
 * is there, it goes on from the page's own state (CI lost a 'commit' once).
 */
function waitForLoadByReadyState(page: Page) {
  const original = page.goto.bind(page);
  page.goto = async (url, options) => {
    if (options?.waitUntil && options.waitUntil !== 'load') return original(url, options);
    // Marks the current document, so a new one can be told apart if the driver loses even 'commit'.
    await page.evaluate(() => ((window as unknown as { __beforeGoto?: boolean }).__beforeGoto = true)).catch(() => {});
    const navigation = original(url, { ...options, waitUntil: 'commit' });
    let response: Awaited<typeof navigation> = null;
    try {
      response = await Promise.race([
        navigation,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no commit yet')), 10_000)),
      ]);
    } catch (error) {
      // Seen once in CI: 'commit' never reported though the page had loaded. Carry on only if a new
      // document is really there; otherwise the navigation failed, so fail as goto would.
      navigation.catch(() => {});
      const replaced = await page
        .evaluate(() => !(window as unknown as { __beforeGoto?: boolean }).__beforeGoto && location.href !== 'about:blank')
        .catch(() => false);
      if (!replaced) {
        if ((error as Error).message === 'no commit yet') response = await navigation;
        else throw error;
      }
    }
    await page.waitForFunction(() => location.href !== 'about:blank' && document.readyState === 'complete', undefined, {
      timeout: options?.timeout,
    });
    return response;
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
  // The Metrics page's recording of tests running: ./showcase.sample.json, a blank poster, and no video.
  await page.route('https://shane24sweeney.github.io/aboutshane/showcase/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    if (file === 'showcase.json') return route.fulfill({ contentType: 'application/json', body: SHOWCASE });
    if (file === 'poster.jpg') return route.fulfill({ contentType: 'image/png', body: BLANK_TILE });
    return route.fulfill({ status: 404, body: '' });
  });
}

export const test = base.extend({
  page: async ({ page, browserName }, use) => {
    if (browserName === 'firefox') waitForLoadByReadyState(page);
    await mockSiteApis(page);
    if (process.env.COVERAGE === '1') collectCoverage(page);
    await use(page);
    if (process.env.COVERAGE === '1') await saveCoverage(page);
  },
});
