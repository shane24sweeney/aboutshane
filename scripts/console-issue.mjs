// Turns the live site's browser console errors (written by tests/e2e/smoke/production-console.spec.ts
// into console-errors/) into one GitHub issue, labelled "console-errors":
//
// - errors today, no open issue: opens one listing each page, device and error;
// - errors today, issue open: updates its list and comments that they were seen again;
// - no errors today, issue open: comments that the morning was clean and closes it.
//
// It acts only if the console checks actually ran (test-results/results.json lists them), so a
// smoke job that failed before testing never closes the issue by mistake.
//
//   GH_TOKEN=... node scripts/console-issue.mjs [results-dir]

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const LABEL = 'console-errors';
const TITLE = 'Browser console errors on the live site';
const dir = process.argv[2] ?? '.';
const results = join(dir, 'test-results', 'results.json');

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();

/** Every error file written today: { path, device, errors[] }. */
export function readErrors(errorsDir) {
  if (!existsSync(errorsDir)) return [];
  return readdirSync(errorsDir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(errorsDir, file), 'utf8')))
    .sort((a, b) => a.path.localeCompare(b.path) || a.device.localeCompare(b.device));
}

/** The issue's text: one row per page and device, its errors quoted as code so nothing renders. */
export function issueBody(found, date, runUrl) {
  const fence = (text) => `\`${String(text).replaceAll('`', 'ˋ').replaceAll('|', '\\|').replaceAll('\n', ' ').slice(0, 300)}\``;
  const rows = found.map(({ path, device, errors }) => `| ${path} | ${device} | ${errors.map(fence).join('<br>')} |`);
  return [
    `The daily check of the live site found errors in the browser console (${date}).`,
    '',
    '| Page | Device | Errors |',
    '| --- | --- | --- |',
    ...rows,
    '',
    `[The run](${runUrl}) · The check: \`tests/e2e/smoke/production-console.spec.ts\`. This issue closes by itself on the first morning with no errors.`,
  ].join('\n');
}

function consoleChecksRan() {
  if (!existsSync(results)) return false;
  return readFileSync(results, 'utf8').includes('production-console.spec.ts');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!consoleChecksRan()) {
    console.log('The console checks did not run; leaving any issue as it is.');
    process.exit(0);
  }
  const found = readErrors(join(dir, 'console-errors'));
  const date = new Date().toISOString().slice(0, 10);
  const runUrl = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`;
  const open = JSON.parse(gh('issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number', '--limit', '1'))[0];

  if (found.length) {
    const body = issueBody(found, date, runUrl);
    if (open) {
      gh('issue', 'edit', String(open.number), '--body', body);
      gh('issue', 'comment', String(open.number), '--body', `Still seen on ${date}: ${found.length} page and device pairs. [The run](${runUrl})`);
      console.log(`Updated issue #${open.number}.`);
    } else {
      try {
        gh('label', 'create', LABEL, '--color', 'd73a4a', '--description', 'Errors in the browser console on the live site');
      } catch {
        // The label already exists.
      }
      console.log(gh('issue', 'create', '--title', TITLE, '--label', LABEL, '--body', body));
    }
  } else if (open) {
    gh('issue', 'close', String(open.number), '--comment', `No console errors on ${date}, on any page or device. [The run](${runUrl})`);
    console.log(`Closed issue #${open.number}.`);
  } else {
    console.log('No console errors, and no issue open.');
  }
}
