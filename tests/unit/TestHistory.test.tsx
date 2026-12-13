import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRun, fetchRuns, longDate, RUNS_URL } from '../../frontend/src/api/history';
import TestHistory from '../../frontend/src/pages/TestHistory';
import metricsSample from '../e2e/support/metrics.sample.json';
import runsSample from '../e2e/support/runs.sample.json';

// The Test history tab: every daily run kept (runs/index.json on GitHub Pages), and each day's figures.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Answers runs/index.json with `index`, and a kept day's file with the sample report. */
function serve(index: unknown = runsSample) {
  const fetchMock = vi.fn((url: string) => Promise.resolve(url.endsWith('index.json') ? json(index) : url.endsWith('.json') ? json(metricsSample) : json({}, 404)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  window.location.hash = '';
});

describe('the kept runs', () => {
  it('lists each day newest first', async () => {
    serve({ version: 1, runs: [...runsSample.runs].reverse() });
    expect((await fetchRuns()).map((run) => run.date)).toEqual(runsSample.runs.map((run) => run.date));
  });

  it('leaves out days that are not well formed, and links only to this repository’s runs', { tags: ['negative', 'security'] }, async () => {
    const [first, second, ...rest] = runsSample.runs;
    serve({
      version: 1,
      runs: [
        { ...first, run: 'https://evil.example/actions/runs/1', checks: -1, coverage: 'lots' },
        { ...second, date: '../../etc' },
        { ...second, status: 'great' },
        null,
        'not a run',
        ...rest,
      ],
    });
    const runs = await fetchRuns();
    expect(runs.map((run) => run.date)).toEqual([first!.date, ...rest.map((run) => run.date)]);
    expect(runs[0]).toMatchObject({ run: null, checks: null, coverage: null });
  });

  it('fails when the index is not one, or is missing', { tags: ['negative'] }, async () => {
    serve({ runs: 'all of them' });
    await expect(fetchRuns()).rejects.toThrow('unexpected format');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, 404)));
    await expect(fetchRuns()).rejects.toThrow('index.json: 404');
  });

  it('reads a day’s figures, and only asks for a day that is a date', { tags: ['negative', 'security'] }, async () => {
    const fetchMock = serve();
    expect((await fetchRun('2026-12-13')).headline).toBe(metricsSample.headline);
    expect(fetchMock).toHaveBeenCalledWith(`${RUNS_URL}2026-12-13.json`, expect.anything());
    await expect(fetchRun('../metrics')).rejects.toThrow('not a date');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ version: 2 })));
    await expect(fetchRun('2026-12-13')).rejects.toThrow('unexpected format');
  });

  it('names a day the same way in every time zone', () => {
    expect(longDate('2026-12-11')).toBe('Fri, Dec 11, 2026');
  });
});

describe('Test history page', () => {
  it('shows every day with its result, counts and evidence, and a trend of checks per day', async () => {
    serve();
    render(<TestHistory />, { wrapper: MemoryRouter });
    expect(screen.getByText('Loading the test history…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: '4 days kept' })).toBeInTheDocument();
    expect(screen.getByText(/Checks run each day, Dec 10 to Dec 13: – on the first day, 5,477 on the latest\./)).toBeInTheDocument();

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['Sun, Dec 13, 2026', 'Sat, Dec 12, 2026', 'Fri, Dec 11, 2026', 'Thu, Dec 10, 2026']);
    const [today, , failing, incomplete] = rows;
    const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent);
    expect(cells(today!)).toEqual(['✓ All passed', '5,477', '0', '0', '23', '99.6%', 'That day’s figuresRun and reports']);
    expect(within(today!).getByRole('link', { name: 'That day’s figures' })).toHaveAttribute('href', '/how-we-test?date=2026-12-13');
    expect(within(today!).getByRole('link', { name: 'Run and reports' })).toHaveAttribute('href', runsSample.runs[0]!.run);
    expect(cells(failing!)).toEqual(['✕ Failures', '3,216 of 3,218', '3', '147', '14', '98.8%', 'Run and reports']);
    expect(within(failing!).queryByRole('link', { name: 'That day’s figures' })).toBeNull();
    expect(cells(incomplete!)).toEqual(['! Incomplete', '–', '–', '–', '–', '–', '']);
    expect(within(incomplete!).queryAllByRole('link')).toHaveLength(0);
  });

  it('scrolls to the day a link points at, once the list has loaded', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.location.hash = '#run-2026-12-11';
    serve();
    render(<TestHistory />, { wrapper: MemoryRouter });
    await screen.findByRole('table');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toHaveAttribute('id', 'run-2026-12-11');
  });

  it('does not scroll for other links', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    window.location.hash = '#history-runs';
    serve();
    render(<TestHistory />, { wrapper: MemoryRouter });
    await screen.findByRole('table');
    expect(scroll).not.toHaveBeenCalled();
  });

  it('says when nothing is kept yet', { tags: ['negative'] }, async () => {
    serve({ version: 1, runs: [] });
    render(<TestHistory />, { wrapper: MemoryRouter });
    expect(await screen.findByText('The first day appears after the next daily test run.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('points to today’s dashboard when the history cannot be loaded', { tags: ['negative'] }, async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, 404)));
    render(<TestHistory />, { wrapper: MemoryRouter });
    expect(await screen.findByText(/The test history could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'quality dashboard' })).toHaveAttribute('href', '/metrics');
  });
});
