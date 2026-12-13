import { mkdirSync, writeFileSync } from 'node:fs';
import { recordConsoleErrors } from '../support/console';
import { pages } from '../support/pages';
import { expect, test } from '../support/smoke-fixtures';
import { given, then, when } from '../support/steps';

// Browser console errors on the live site, page by page, on each device the smoke suite runs on.
// The regression suite checks the same against the local build; this catches what only happens
// in production (the real API, CloudFront, Google Analytics, the daily report on GitHub Pages).
// Each error found is also written to console-errors/, and the daily workflow turns them into one
// GitHub issue (scripts/console-issue.mjs), closed again on the first clean morning.

export const CONSOLE_DIR = 'console-errors';

test.describe('browser console on the live site', () => {
  for (const { path } of pages) {
    test(`${path} logs no errors to the console`, async ({ page, baseURL }, testInfo) => {
      let errors: () => string[] = () => [];
      await given('console errors and uncaught exceptions are being recorded', () => {
        errors = recordConsoleErrors(page, new URL(baseURL!).host);
      });
      await when(`the visitor opens ${path} and it settles`, async () => {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
      });
      await then('nothing was logged as an error', () => {
        const found = errors();
        if (found.length) {
          mkdirSync(CONSOLE_DIR, { recursive: true });
          const name = `${testInfo.project.name}${path.replaceAll('/', '_')}.json`;
          writeFileSync(`${CONSOLE_DIR}/${name}`, JSON.stringify({ path, device: testInfo.project.name, errors: found }));
        }
        expect(found).toEqual([]);
      });
    });
  }
});
