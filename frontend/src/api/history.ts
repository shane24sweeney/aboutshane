import { REPORT_URL, type Metrics } from './metrics';

// Every daily run's results, kept by scripts/test-report/archive.mjs on the report-history branch
// and published with the report on GitHub Pages: runs/index.json lists the days, and
// runs/<date>.json holds a day's full figures (the same shape as metrics.json).

export const RUNS_URL = `${REPORT_URL}runs/`;

export type RunStatus = 'healthy' | 'attention' | 'incomplete';

export interface Run {
  /** The UTC date the report was built: YYYY-MM-DD. */
  date: string;
  status: RunStatus;
  checks: number | null;
  checksPassed: number | null;
  failed: number | null;
  flaky: number | null;
  /** End-to-end tests skipped. */
  skipped: number | null;
  devices: number | null;
  /** Lines covered, UI and API together, in percent. */
  coverage: number | null;
  /** The load test's median response time, in ms. */
  median: number | null;
  /** The GitHub Actions run, where its full reports can be downloaded for 90 days. */
  run: string | null;
  /** Whether runs/<date>.json has the day's full figures. */
  detail: boolean;
}

export const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RUN_URL = /^https:\/\/github\.com\/shane24sweeney\/aboutshane\/actions\/runs\/\d+$/;
const STATUSES: readonly unknown[] = ['healthy', 'attention', 'incomplete'];

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

/** A day from the index, or null if it isn't one: the file comes from outside the site. */
function toRun(value: unknown): Run | null {
  if (typeof value !== 'object' || value === null) return null;
  const run = value as Record<string, unknown>;
  if (typeof run.date !== 'string' || !DATE.test(run.date) || !STATUSES.includes(run.status)) return null;
  return {
    date: run.date,
    status: run.status as RunStatus,
    checks: count(run.checks),
    checksPassed: count(run.checksPassed),
    failed: count(run.failed),
    flaky: count(run.flaky),
    skipped: count(run.skipped),
    devices: count(run.devices),
    coverage: count(run.coverage),
    median: count(run.median),
    run: typeof run.run === 'string' && RUN_URL.test(run.run) ? run.run : null,
    detail: run.detail === true,
  };
}

async function getJson(file: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${RUNS_URL}${file}`, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return response.json();
}

/** Every day kept, newest first. Malformed days are left out. */
export async function fetchRuns(signal?: AbortSignal): Promise<Run[]> {
  const index = (await getJson('index.json', signal)) as { version?: unknown; runs?: unknown };
  if (index?.version !== 1 || !Array.isArray(index.runs)) throw new Error('index.json: unexpected format');
  return index.runs
    .map(toRun)
    .filter((run): run is Run => run !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** One day's full figures. */
export async function fetchRun(date: string, signal?: AbortSignal): Promise<Metrics> {
  if (!DATE.test(date)) throw new Error(`not a date: ${date}`);
  const metrics = (await getJson(`${date}.json`, signal)) as Metrics;
  if (metrics?.version !== 1 || !metrics.grid) throw new Error(`${date}.json: unexpected format`);
  return metrics;
}

/** "Sun, Dec 13, 2026", for a YYYY-MM-DD date, whatever the visitor's time zone. */
export function longDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
