// Keeps each day's results for good, for the site's Test history tab.
//
//   node scripts/test-report/archive.mjs <site> <history>
//
// <site> is the report build.mjs just made (metrics.json, history.json). <history> is a checkout of
// the report-history branch, which gets:
//   runs/<date>.json  that day's metrics.json, made small: every grid cell keeps its counts, but only
//                     the failed and flaky tests keep their names (about 55 KB instead of 530 KB)
//   runs/index.json   one line per day, newest first: its result, counts and run link
// The daily workflow commits them and publishes runs/ with the report on GitHub Pages (no cost: the
// repository is public). Days before this script existed come from history.json, without details.
// <date> is the UTC date the report was built, as in history.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RUN_URL = /^https:\/\/github\.com\/shane24sweeney\/aboutshane\/actions\/runs\/\d+$/;
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const runLink = (value) => (typeof value === 'string' && RUN_URL.test(value) ? value : null);

/** The day's metrics.json without what the archive doesn't need. */
export function compact(metrics) {
  const cells = Object.fromEntries(
    Object.entries(metrics.grid.cells).map(([key, cell]) => [
      key,
      // The link points into the latest report, not that day's, so it goes.
      { ...cell, link: '', tests: cell.tests.filter((test) => test.s !== 'passed') },
    ]),
  );
  // history is in the index; delivery is about the 30 days before, not the day.
  const { history: _history, delivery: _delivery, ...rest } = metrics;
  return { ...rest, delivery: null, history: [], grid: { ...metrics.grid, cells } };
}

/** One day in the index, from history.json's line for it, and the day's metrics when there are details. */
export function entry(line, metrics) {
  return {
    date: line.date,
    status: line.status,
    checks: finite(line.checks),
    checksPassed: finite(line.checksPassed),
    failed: finite(line.failed),
    flaky: finite(metrics?.overall?.flaky),
    skipped: finite(metrics?.qa?.regression?.totals?.skipped),
    devices: finite(metrics?.qa?.regression?.devices),
    coverage: finite(line.coverage),
    median: finite(line.median),
    run: runLink(line.run ?? metrics?.runUrl),
    detail: Boolean(metrics),
  };
}

/**
 * The index with every day in history.json added, and `date` replaced by the day just built. Days
 * already kept keep their details; new days from history.json have none.
 */
export function mergeIndex(index, history, date, metrics) {
  const days = new Map((index?.runs ?? []).map((run) => [run.date, run]));
  for (const line of history) if (!days.has(line.date)) days.set(line.date, entry(line));
  const today = history.find((line) => line.date === date);
  if (today) days.set(date, entry(today, metrics));
  return { version: 1, runs: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

/** The files archive() reads and writes; tests pass their own. */
export const nodeFiles = {
  read: (path) => readFileSync(path, 'utf8'),
  exists: (path) => existsSync(path),
  write: (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  },
};

/** Keeps the day in <site> in <out>/runs; returns its date. */
export function archive(site, out, files = nodeFiles) {
  const metrics = JSON.parse(files.read(join(site, 'metrics.json')));
  const history = JSON.parse(files.read(join(site, 'history.json')));
  const date = metrics.generatedAt.slice(0, 10);
  const runs = join(out, 'runs');
  files.write(join(runs, `${date}.json`), JSON.stringify(compact(metrics)));
  const indexFile = join(runs, 'index.json');
  const index = files.exists(indexFile) ? JSON.parse(files.read(indexFile)) : null;
  files.write(indexFile, `${JSON.stringify(mergeIndex(index, history, date, metrics), null, 1)}\n`);
  return date;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [site = 'site', out = 'history'] = process.argv.slice(2);
  console.log(`Kept the results of ${archive(site, out)} in ${join(out, 'runs')}`);
}
