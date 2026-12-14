import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { type BrowserContext, type BrowserContextOptions, type Page, test } from '@playwright/test';
import { mockSiteApis } from '../support/fixtures';

// Records one short video ("reel") of a few checks running, for the How we test page (and, for the
// desktop reel, the Metrics page). The daily workflow runs every reel (`npm run test:showcase`)
// against the local build with the regression suite's mocked APIs, and publishes the videos,
// posters and reels.json to GitHub Pages, so the site itself never serves them. Every check in a
// reel is also covered by the regression suite; here they run slowed down in one window, each
// captioned with its name and then its result. A failing check shows as failed: nothing is hidden.

// Where the videos, posters and reels.json go. The daily report job records its reels (*.report.spec.ts)
// straight into the published folder, next to the reels the showcase job made: SHOWCASE_OUT=site/showcase.
export const OUT = process.env.SHOWCASE_OUT ?? 'showcase-output';

/** The reels in the order the How we test page shows them: the first eight, then one per pyramid layer. */
export const REEL_ORDER = [
  'showcase',
  'iphone',
  'android',
  'firefox',
  'accessibility',
  'security',
  'time',
  'heavy-pill',
  'unit',
  'api',
  'live-site',
  'load',
] as const;
export type ReelSlug = (typeof REEL_ORDER)[number];

export interface ReelResult {
  title: string;
  status: 'passed' | 'failed';
  durationMs: number;
}

interface ReelOptions {
  slug: ReelSlug;
  /** The reel's name on the page, e.g. "On an iPhone". */
  title: string;
  /** One or two sentences: what kind of testing it shows, and why. */
  about: string;
  /** The checks' titles, in the order they run, for the "Test 2 of 4" captions. */
  titles: string[];
  /** Device emulation and the like; the video is recorded at the viewport's size. */
  context?: BrowserContextOptions;
  /** Serve the real daily report instead of the regression suite's sample (only the dashboard is shown). */
  realReport?: boolean;
  /** The regression suite's stand-ins for the site's APIs; false for the live site, which uses its own. */
  mocks?: boolean;
}

type Tone = 'running' | 'passed' | 'failed';

/**
 * Sets up a reel in the calling spec file: one browser window shared by its tests (run in order),
 * captions, and the files written at the end. Returns the page, for the tests to drive.
 */
export function recordReel(options: ReelOptions) {
  const { slug, titles } = options;
  let context: BrowserContext;
  let page: Page;
  let caption: { text: string; tone: Tone } = { text: '', tone: 'running' };
  const results: ReelResult[] = [];

  /** Draws the caption in the corner of the page; drawn again after every page load. */
  async function showCaption(text: string, tone: Tone) {
    caption = { text, tone };
    await page
      .evaluate(({ text, tone }) => {
        let el = document.getElementById('showcase-caption');
        if (!el) {
          el = document.createElement('div');
          el.id = 'showcase-caption';
          el.setAttribute('aria-hidden', 'true');
          el.style.cssText =
            'position:fixed;left:12px;right:12px;bottom:12px;z-index:99999;width:fit-content;max-width:calc(100% - 24px);padding:10px 14px;border-radius:10px;font:600 16px/1.35 system-ui,sans-serif;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none';
          document.body.appendChild(el);
        }
        el.textContent = text;
        el.style.background = tone === 'passed' ? '#1f7a3a' : tone === 'failed' ? '#a4282b' : '#1f2a37';
      }, caption)
      .catch(() => {});
  }

  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ browser }, testInfo) => {
    const { baseURL } = testInfo.project.use;
    const viewport = options.context?.viewport ?? { width: 1280, height: 720 };
    // Desktop reels are scaled down to 960×540; phones keep their own size.
    const size = viewport.width > 960 ? { width: 960, height: Math.round((960 / viewport.width) * viewport.height) } : viewport;
    context = await browser.newContext({ baseURL, viewport, ...options.context, recordVideo: { dir: testInfo.outputPath('video'), size } });
    page = await context.newPage();
    if (options.mocks !== false) await mockSiteApis(page);
    if (options.realReport) {
      // The dashboard shows the real daily report (public, on GitHub Pages), not the regression
      // suite's sample, so the recording never shows made-up results.
      await page.unroute('https://shane24sweeney.github.io/aboutshane/metrics.json');
      await page.unroute('https://shane24sweeney.github.io/aboutshane/showcase/**');
    }
    page.on('load', () => void showCaption(caption.text, caption.tone));
  });

  // Playwright requires an object pattern here, even when no fixture is used.
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(async ({}, testInfo) => {
    await showCaption(`Test ${titles.indexOf(testInfo.title) + 1} of ${titles.length} · ${testInfo.title}`, 'running');
  });

  // eslint-disable-next-line no-empty-pattern
  test.afterEach(async ({}, testInfo) => {
    const passed = testInfo.status === testInfo.expectedStatus;
    results.push({ title: testInfo.title, status: passed ? 'passed' : 'failed', durationMs: testInfo.duration });
    await showCaption(`${passed ? '✓ Passed' : '✕ Failed'} · ${testInfo.title}`, passed ? 'passed' : 'failed');
    await page.waitForTimeout(1200);
  });

  test.afterAll(async () => {
    mkdirSync(OUT, { recursive: true });
    // A reel whose first test failed before its poster() call still lists a poster, and the How we
    // test page loads it: a missing one was a 404 on the live site (2026-12-14). Take it from
    // where the recording ended, failure and all.
    if (!existsSync(`${OUT}/${slug}.jpg`)) {
      await page.screenshot({ path: `${OUT}/${slug}.jpg`, type: 'jpeg', quality: 70, scale: 'css' }).catch(() => {});
    }
    const video = page.video();
    await context.close();
    await video?.saveAs(`${OUT}/${slug}.webm`);
    const reel = {
      slug,
      title: options.title,
      about: options.about,
      recordedAt: new Date().toISOString(),
      video: `${slug}.webm`,
      // Listed only if it exists: without one the page leaves the reel out rather than load a 404.
      ...(existsSync(`${OUT}/${slug}.jpg`) ? { poster: `${slug}.jpg` } : {}),
      tests: results,
    };
    // The desktop reel is also the Metrics page's "Watch the tests run" (showcase.json).
    if (slug === 'showcase') writeFileSync(`${OUT}/showcase.json`, `${JSON.stringify(reel, null, 2)}\n`);
    // reels.json lists every reel recorded so far, in the page's order. Reels are recorded one at a
    // time (--workers=1), so reading and rewriting it here is safe.
    const file = `${OUT}/reels.json`;
    const reels: { slug: ReelSlug }[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).reels : [];
    const merged = [...reels.filter((r) => r.slug !== slug), reel].sort((a, b) => REEL_ORDER.indexOf(a.slug) - REEL_ORDER.indexOf(b.slug));
    writeFileSync(file, `${JSON.stringify({ reels: merged }, null, 2)}\n`);
  });

  return {
    page: () => page,
    /** Saves the reel's poster frame: call it once the first page is showing, with its caption. */
    poster: async () => {
      mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: `${OUT}/${slug}.jpg`, type: 'jpeg', quality: 70, scale: 'css' });
    },
  };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/**
 * Serves the files in `dir` on localhost, for the reels that film the daily report's own pages (the
 * JMeter dashboard, the JaCoCo coverage report). Folders serve their index.html. Resolves once listening.
 */
export async function serveDirectory(dir: string, port: number): Promise<{ close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(dir, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  return { close: () => new Promise((resolve) => server.close(() => resolve())) };
}
