import { describe, expect, it } from 'vitest';
import type { Metrics } from '../../frontend/src/api/metrics';
import { archive, compact, entry, mergeIndex, type Files, type HistoryLine } from '../../scripts/test-report/archive.mjs';
import metricsSample from '../e2e/support/metrics.sample.json';

// The Test history: each day's results kept by the daily run (scripts/test-report/archive.mjs).

const RUN = 'https://github.com/shane24sweeney/aboutshane/actions/runs/49139670245';

/** The sample report, built on `date`, with one passing and one failing test in its first grid cell. */
function report(date = '2026-12-13'): Metrics {
  const metrics = structuredClone(metricsSample) as unknown as Metrics;
  metrics.generatedAt = `${date}T17:31:27.465Z`;
  metrics.runUrl = RUN;
  const [key] = Object.keys(metrics.grid.cells);
  metrics.grid.cells[key!] = { ...metrics.grid.cells[key!]!, link: 'regression/index.html', tests: [{ t: 'passes', s: 'passed' }, { t: 'breaks', s: 'failed' }] };
  return metrics;
}

const line = (date: string, extra: Partial<HistoryLine> = {}): HistoryLine => ({ date, status: 'healthy', checks: 5477, checksPassed: 5477, failed: 0, coverage: 99.5, median: 77, run: RUN, ...extra });

describe('keeping a day’s results', () => {
  it('keeps every grid count, but only the names of tests that did not pass, and nothing about other days', () => {
    const kept = compact(report());
    const [key] = Object.keys(kept.grid.cells);
    expect(kept.grid.cells[key!]).toMatchObject({ link: '', tests: [{ t: 'breaks', s: 'failed' }] });
    expect(Object.keys(kept.grid.cells)).toHaveLength(Object.keys(report().grid.cells).length);
    expect(kept.history).toEqual([]);
    expect(kept.delivery).toBeNull();
    expect(kept.qa).toEqual(report().qa);
  });

  it('lists a day with its counts and run, and keeps out what is not a number or not this repository’s run', { tags: ['negative', 'security'] }, () => {
    expect(entry(line('2026-12-13'), report())).toEqual({
      date: '2026-12-13', status: 'healthy', checks: 5477, checksPassed: 5477, failed: 0,
      flaky: report().overall.flaky, skipped: report().qa.regression!.totals.skipped, devices: report().qa.regression!.devices, coverage: 99.5, median: 77, run: RUN, detail: true,
    });
    const odd = entry(line('2026-11-21', { checks: Number.NaN, coverage: null, run: 'https://evil.example/runs/1' }));
    expect(odd).toMatchObject({ checks: null, coverage: null, run: null, flaky: null, skipped: null, devices: null, detail: false });
  });

  it('adds the days from history.json, replaces the day just built, and keeps the details of days already kept', () => {
    const before = mergeIndex(null, [line('2026-12-11'), line('2026-12-12')], '2026-12-12', report('2026-12-12'));
    expect(before.runs.map((run) => [run.date, run.detail])).toEqual([['2026-12-12', true], ['2026-12-11', false]]);

    const after = mergeIndex(before, [line('2026-12-12'), line('2026-12-13', { checks: 5480 })], '2026-12-13', report());
    expect(after.version).toBe(1);
    expect(after.runs.map((run) => [run.date, run.detail, run.checks])).toEqual([
      ['2026-12-13', true, 5480],
      ['2026-12-12', true, 5477],
      ['2026-12-11', false, 5477],
    ]);
  });

  it('does not invent a day that history.json does not have', { tags: ['negative'] }, () => {
    expect(mergeIndex(null, [line('2026-12-12')], '2026-12-13', report()).runs.map((run) => run.date)).toEqual(['2026-12-12']);
  });

  it('writes the day’s file and the index, adding to an index already there', () => {
    const disk = new Map<string, string>();
    const files: Files = { read: (path) => disk.get(path) ?? '', exists: (path) => disk.has(path), write: (path, text) => void disk.set(path, text) };
    disk.set('site/metrics.json', JSON.stringify(report('2026-12-12')));
    disk.set('site/history.json', JSON.stringify([line('2026-12-12')]));
    expect(archive('site', 'history', files)).toBe('2026-12-12');

    disk.set('site/metrics.json', JSON.stringify(report('2026-12-13')));
    disk.set('site/history.json', JSON.stringify([line('2026-12-12'), line('2026-12-13')]));
    expect(archive('site', 'history', files)).toBe('2026-12-13');

    const index = JSON.parse(disk.get('history/runs/index.json')!) as { runs: { date: string; detail: boolean }[] };
    expect(index.runs.map((run) => [run.date, run.detail])).toEqual([['2026-12-13', true], ['2026-12-12', true]]);
    expect((JSON.parse(disk.get('history/runs/2026-12-12.json')!) as Metrics).generatedAt).toBe('2026-12-12T17:31:27.465Z');
  });
});
