import { mkdirSync, writeFileSync } from 'node:fs';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { mockSiteApis } from '../support/fixtures';
import { groupLink } from '../support/navigate';

// A short recording of a few end-to-end checks, for the Metrics page. The daily workflow runs it
// (`npm run test:showcase`) against the local build with the same mocked APIs as the regression
// suite, and publishes the video, a poster frame and showcase.json to GitHub Pages, so the site
// itself never serves it. Every check here is also covered by the regression suite; these run
// slowed down in one browser window, each captioned with its name and then its result.

const OUT = 'showcase-output';
const SIZE = { width: 960, height: 540 };

test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;
let caption = { text: '', tone: 'running' as 'running' | 'passed' | 'failed' };
const results: { title: string; status: string; durationMs: number }[] = [];

/** Draws the caption in the corner of the page; drawn again after every page load. */
async function showCaption(text: string, tone: typeof caption.tone) {
  caption = { text, tone };
  await page
    .evaluate(({ text, tone }) => {
      let el = document.getElementById('showcase-caption');
      if (!el) {
        el = document.createElement('div');
        el.id = 'showcase-caption';
        el.setAttribute('aria-hidden', 'true');
        el.style.cssText =
          'position:fixed;left:16px;bottom:16px;z-index:99999;max-width:70%;padding:10px 14px;border-radius:10px;font:600 17px/1.35 system-ui,sans-serif;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none';
        document.body.appendChild(el);
      }
      el.textContent = text;
      el.style.background = tone === 'passed' ? '#1f7a3a' : tone === 'failed' ? '#a4282b' : '#1f2a37';
    }, caption)
    .catch(() => {});
}

test.beforeAll(async ({ browser }, testInfo) => {
  const { baseURL } = testInfo.project.use;
  context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 720 }, recordVideo: { dir: testInfo.outputPath('video'), size: SIZE } });
  page = await context.newPage();
  await mockSiteApis(page);
  // The dashboard shows the real daily report (public, on GitHub Pages), not the regression suite's
  // sample, so the recording never shows made-up results.
  await page.unroute('https://shane24sweeney.github.io/aboutshane/metrics.json');
  await page.unroute('https://shane24sweeney.github.io/aboutshane/showcase/**');
  page.on('load', () => void showCaption(caption.text, caption.tone));
});

/** The checks in the order they run, for the "Test 2 of 5" captions. */
const TITLES = [
  'the navigation opens every section',
  'site search opens a page from the keyboard',
  'the contact form says which fields are blank and sends nothing',
  'the testimonials carousel moves to the next testimonial',
  'the quality dashboard draws every test in 3D and finds a polluting test',
];

// Playwright requires an object pattern here, even when no fixture is used.
// eslint-disable-next-line no-empty-pattern
test.beforeEach(async ({}, testInfo) => {
  await showCaption(`Test ${TITLES.indexOf(testInfo.title) + 1} of ${TITLES.length} · ${testInfo.title}`, 'running');
});

// Playwright requires an object pattern here, even when no fixture is used.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  const passed = testInfo.status === testInfo.expectedStatus;
  results.push({ title: testInfo.title, status: passed ? 'passed' : 'failed', durationMs: testInfo.duration });
  await showCaption(`${passed ? '✓ Passed' : '✕ Failed'} · ${testInfo.title}`, passed ? 'passed' : 'failed');
  await page.waitForTimeout(1200);
});

test.afterAll(async () => {
  mkdirSync(OUT, { recursive: true });
  const video = page.video();
  await context.close();
  await video?.saveAs(`${OUT}/showcase.webm`);
  writeFileSync(
    `${OUT}/showcase.json`,
    `${JSON.stringify({ recordedAt: new Date().toISOString(), video: 'showcase.webm', poster: 'poster.jpg', tests: results }, null, 2)}\n`,
  );
});

test('the navigation opens every section', async () => {
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
  // The poster frame: the home page with the first caption.
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: `${OUT}/poster.jpg`, type: 'jpeg', quality: 70, scale: 'css' });
  for (const [group, heading] of [
    ['Experience', 'Professional Experience'],
    ['Projects', 'Quality dashboard'],
    ['About', 'About Shane'],
    ['Contact', 'Send me a message.'],
  ] as const) {
    await groupLink(page, group).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('site search opens a page from the keyboard', async () => {
  await page.goto('/home');
  await page.locator('body').press('/');
  const box = page.getByRole('combobox', { name: 'Search the site' });
  await expect(box).toBeFocused();
  await box.pressSequentially('Helen', { delay: 120 });
  const results = page.getByRole('listbox', { name: 'Search results' }).getByRole('option');
  await expect(results.first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(results.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/running');
});

test('the contact form says which fields are blank and sends nothing', async () => {
  let sent = 0;
  await page.route('**/api/contact', (route) => {
    sent += 1;
    return route.fulfill({ status: 202, json: { status: 'received' } });
  });
  await page.goto('/contact');
  await page.getByLabel('Name').fill('   ');
  await page.getByLabel('E-mail').pressSequentially('jane@example.com', { delay: 40 });
  await page.getByLabel('Message').fill('   ');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('Please enter your name.')).toBeVisible();
  await expect(page.getByText('Please enter a message.')).toBeVisible();
  expect(sent).toBe(0);
});

test('the testimonials carousel moves to the next testimonial', async () => {
  await page.goto('/testimonials');
  const position = page.locator('.site-carousel-position');
  await expect(position).toHaveText(/^1 of /);
  await page.getByRole('button', { name: 'Pause slideshow' }).click();
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(position).toHaveText(/^2 of /);
});

test('the quality dashboard draws every test in 3D and finds a polluting test', async () => {
  await page.goto('/metrics');
  await expect(page.getByTestId('test-grid-3d').locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  const section = page.getByRole('region', { name: 'Finding a polluting test: the Heavy Pill method' });
  await section.scrollIntoViewIfNeeded();
  // Start over also stops it playing by itself, so the clicks below decide the step.
  await section.getByRole('button', { name: 'Start over' }).click();
  for (let i = 0; i < 3; i += 1) await section.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('polluter-step')).toContainText('Run 4 of');
});
