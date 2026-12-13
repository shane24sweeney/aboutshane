import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Metrics } from '../../frontend/src/api/metrics';
import { fetchReels, SHOWCASE_URL } from '../../frontend/src/api/showcase';
import { flakeToday, framesMatrix, percent, pyramid, screenKind, screensTested, TMMI, wilson } from '../../frontend/src/content/qaStrategy';
import HowWeTest from '../../frontend/src/pages/HowWeTest';
import metricsSample from '../e2e/support/metrics.sample.json';
import reelsSample from '../e2e/support/reels.sample.json';

const metrics = metricsSample as unknown as Metrics;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** jsdom has no scrollIntoView: give elements one for a test; afterEach takes it away again. */
function stubScroll(scroll: (this: Element) => void) {
  Element.prototype.scrollIntoView = scroll;
}
afterEach(() => {
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

/** Answers metrics.json and reels.json with the given bodies. */
function serve(reels: unknown = reelsSample, report: unknown = metrics) {
  const fetchMock = vi.fn((url: string) =>
    Promise.resolve(url.endsWith('reels.json') ? json(reels) : url.endsWith('metrics.json') ? json(report) : json({}, 404)),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('the 95% Wilson interval', () => {
  it('brackets the observed rate', () => {
    const { low, high } = wilson(5, 100);
    expect(low).toBeLessThan(0.05);
    expect(high).toBeGreaterThan(0.05);
    expect(low).toBeCloseTo(0.0215, 3);
    expect(high).toBeCloseTo(0.1118, 3);
  });

  it('gives a small but non-zero upper bound when nothing was seen', { tags: ['negative'] }, () => {
    const { low, high } = wilson(0, 3000);
    expect(low).toBeCloseTo(0, 10);
    expect(high).toBeGreaterThan(0);
    expect(high).toBeLessThan(0.0015);
  });

  it('says nothing is known with no runs at all', { tags: ['negative'] }, () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it('writes small rates with two decimals', () => {
    expect(percent(0.00123)).toBe('0.12%');
    expect(percent(0.25)).toBe('25.0%');
  });
});

describe('rules × frames', () => {
  it('reads the daily grid, marking where each area was not run', () => {
    const matrix = framesMatrix(metrics.grid);
    expect(matrix.rows).toEqual(metrics.grid.rows.map((r) => r.name));
    expect(matrix.columns).toEqual(metrics.grid.columns.map((c) => c.name));
    const checked = Object.values(metrics.grid.cells).filter((c) => c.passed + c.failed + c.flaky > 0).length;
    expect(matrix.checked).toBe(checked);
    expect(matrix.cells.flat().some((c) => c.result === 'none')).toBe(true);
  });

  it('marks a failure over a retry, and a retry over a pass', () => {
    const grid = {
      rows: [{ name: 'Pages' }],
      columns: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
      cells: {
        '0|0': { passed: 3, failed: 1, flaky: 1, skipped: 0, link: '', tests: [] },
        '0|1': { passed: 3, failed: 0, flaky: 1, skipped: 0, link: '', tests: [] },
        '0|2': { passed: 3, failed: 0, flaky: 0, skipped: 0, link: '', tests: [] },
      },
    };
    const matrix = framesMatrix(grid);
    expect(matrix.cells[0]!.map((c) => c.result)).toEqual(['failed', 'flaky', 'passed']);
    expect(matrix.holding).toBe(0);
  });

  it('counts the flaky end-to-end tests today, and where they were', () => {
    const today = flakeToday(metrics);
    expect(today.total).toBe((metrics.qa.regression?.total ?? 0) + (metrics.qa.smoke?.total ?? 0));
    expect(today.low).toBeLessThanOrEqual(today.flaky / today.total);
  });
});

describe('the test pyramid', () => {
  it('counts each layer once, base widest, and says the shape holds', () => {
    const { layers, holds } = pyramid(metrics);
    expect(layers.map((l) => l.name)).toEqual(['Load', 'Live site', 'End to end', 'Unit and API']);
    expect(layers[3]!.tests).toBe(metrics.development.ui!.total + metrics.development.api!.total);
    expect(layers[2]).toMatchObject({ tests: 112, runs: metrics.qa.regression!.total, devices: metrics.qa.regression!.devices });
    expect(holds).toBe(true);
  });

  it('calls a top-heavy day what it is', { tags: ['negative'] }, () => {
    const heavy = structuredClone(metrics);
    heavy.qa.regression!.distinct = 10_000;
    expect(pyramid(heavy).holds).toBe(false);
  });

  it('waits for a report that has distinct counts', { tags: ['negative'] }, () => {
    const old = structuredClone(metrics);
    delete old.qa.regression!.distinct;
    const { layers, holds } = pyramid(old);
    expect(layers[2]!.tests).toBeNull();
    expect(holds).toBeNull();
  });
});

describe('the screens frame', () => {
  // Every device the daily run tested on December 13, 2026, as scripts/test-report/build.mjs names them.
  const devices = (...names: string[]) => names.map((device) => ({ device, regression: null, smoke: null }));
  const all = devices(
    'Desktop (Chrome)', 'Android · Pixel 7', 'Android · Galaxy S24', 'iPhone 15', 'iPhone SE', 'iPhone 15 Pro Max',
    'Google Chrome', 'Microsoft Edge', 'Firefox', 'Safari (macOS)', 'iPad (11th gen)', 'iPad mini', 'iPad Pro 11"',
    'iPhone 16e', 'iPhone Air', 'iPhone 17 Pro', 'iPhone 17 Pro Max', 'Android tablet · Galaxy Tab S9',
    'Android · Pixel 9', 'Android · Pixel 10 Pro XL', 'Android · Galaxy A55', 'Android · Galaxy Z Flip7',
    'Android · Galaxy Z Fold7 (unfolded)',
  );

  it('counts the tablets and phones the daily run tested', () => {
    expect(all.filter(({ device }) => screenKind(device) === 'desktop')).toHaveLength(5);
    expect(screensTested(all)).toBe('Desktop, 4 tablets and 14 phones; mouse, touch and keyboard');
  });

  it('says one of a kind in the singular, and leaves out kinds not tested', () => {
    expect(screensTested(devices('Desktop (Chrome)', 'iPad mini'))).toBe('Desktop and 1 tablet; mouse, touch and keyboard');
    expect(screensTested(devices('iPhone 15'))).toBe('1 phone; mouse, touch and keyboard');
  });

  it('falls back to words, not a zero, when the report lists no devices', { tags: ['negative'] }, () => {
    expect(screensTested([])).toBe('Desktops, tablets and phones; mouse, touch and keyboard');
  });
});

describe('the TMMi self-assessment', () => {
  it('rates every process area of levels 2 to 5, each with its evidence', () => {
    expect(TMMI.map((l) => l.level)).toEqual([2, 3, 4, 5]);
    expect(TMMI.map((l) => l.areas.length)).toEqual([5, 5, 3, 3]);
    for (const { areas } of TMMI) for (const { evidence } of areas) expect(evidence.length).toBeGreaterThan(20);
  });
});

describe('the recordings list', () => {
  it('keeps only well-formed recordings from the report folder', { tags: ['negative', 'security'] }, async () => {
    const [first, second, ...rest] = reelsSample.reels;
    serve({ reels: [{ ...first, video: 'https://evil.example/x.webm' }, { ...second, slug: '../up' }, { title: 'no files' }, ...rest] });
    const reels = await fetchReels();
    expect(reels.map((r) => r.slug)).toEqual(rest.map((r) => r.slug));
  });

  it('fails when the file is not a list of recordings', { tags: ['negative'] }, async () => {
    serve({ nope: true });
    await expect(fetchReels()).rejects.toThrow('unexpected format');
  });
});

describe('How we test page', () => {
  it('shows the pyramid from today’s report, and the TMMi table, labelled as a self-assessment', async () => {
    serve();
    render(<HowWeTest />, { wrapper: MemoryRouter });
    const layers = await screen.findByRole('list', { name: /from the top of the pyramid to its base/ });
    expect(within(layers).getAllByRole('listitem')).toHaveLength(4);
    expect(within(layers).getByText(/112 tests · 665 runs on 6 browsers and devices/)).toBeInTheDocument();
    expect(screen.getByText(/the shape holds/)).toBeInTheDocument();
    const table = screen.getByRole('region', { name: 'TMMi self-assessment' });
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 16);
    expect(screen.getByText('This is a self-assessment')).toBeInTheDocument();
  });

  it('counts the screens in the Frames list from today’s report, and says it in words until then', async () => {
    serve();
    render(<HowWeTest />, { wrapper: MemoryRouter });
    expect(screen.getByText(/^Desktops, tablets and phones; mouse/)).toBeInTheDocument();
    expect(await screen.findByText('Desktop and 5 phones; mouse, touch and keyboard', { exact: false })).toBeInTheDocument();
  });

  it('shows a past day’s results from the Test history, saying which day', async () => {
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(url.endsWith('runs/2026-12-11.json') ? json(metrics) : url.endsWith('reels.json') ? json(reelsSample) : json({}, 404)),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <MemoryRouter initialEntries={['/how-we-test?date=2026-12-11']}>
        <HowWeTest />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Showing the results of Fri, Dec 11, 2026, kept in the Test history.');
    expect(screen.getByRole('link', { name: 'Test history' })).toHaveAttribute('href', '/test-history#run-2026-12-11');
    expect(screen.getByRole('link', { name: 'Back to today' })).toHaveAttribute('href', '/how-we-test');
    expect(screen.getByText('Loading that day’s results…')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'That day’s grid' })).toBeInTheDocument();
    expect(screen.getByText(/^On Fri, Dec 11, 2026, /)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'That day’s tests, from the top of the pyramid to its base' })).toBeInTheDocument();
    expect(screen.getByText(/^On Fri, Dec 11, 2026: /)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/metrics\.json$/), expect.anything());
  });

  it('says so when that day is not kept', { tags: ['negative'] }, async () => {
    serve();
    render(
      <MemoryRouter initialEntries={['/how-we-test?date=2026-01-01']}>
        <HowWeTest />
      </MemoryRouter>,
    );
    expect(await screen.findByText('That day’s results could not be loaded.')).toBeInTheDocument();
    expect(screen.getByText('That day’s numbers could not be loaded.')).toBeInTheDocument();
  });

  it('shows today’s results when the date is not one', { tags: ['negative', 'security'] }, async () => {
    const fetchMock = serve();
    render(
      <MemoryRouter initialEntries={['/how-we-test?date=../../metrics']}>
        <HowWeTest />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { level: 3, name: 'Today’s grid' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('/runs/'), expect.anything());
  });

  it('shows the two quotes, attributed honestly', async () => {
    serve();
    render(<HowWeTest />, { wrapper: MemoryRouter });
    const quotes = screen.getByRole('group', { name: 'Two quotes' });
    expect(within(quotes).getByText('Life is like riding a bicycle. To keep your balance, you must keep moving.')).toBeInTheDocument();
    expect(within(quotes).getByText(/letter to his son Eduard, 1930/)).toBeInTheDocument();
    expect(within(quotes).getByText(/Ancora imparo/)).toBeInTheDocument();
    expect(within(quotes).getByText(/Traditionally attributed to Michelangelo/)).toBeInTheDocument();
  });

  it('shows today’s rules × frames grid and every recording, posters only until played', async () => {
    const fetchMock = serve();
    const { container } = render(<HowWeTest />, { wrapper: MemoryRouter });
    expect(await screen.findByRole('region', { name: 'Rules by frame, today' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 3, name: 'On an iPhone' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^▶ Play: / })).toHaveLength(reelsSample.reels.length);
    expect(container.querySelector('video')).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(`${SHOWCASE_URL}reels.json`, expect.anything());

    fireEvent.click(screen.getByRole('button', { name: '▶ Play: Security and bad input' }));
    expect(container.querySelectorAll('video')).toHaveLength(1);
    expect(container.querySelector('video')).toHaveAttribute('src', `${SHOWCASE_URL}security.webm`);
  });

  it('names the devices where tests passed only on a retry', async () => {
    const devices = metrics.devices.map((d, i) => (i === 0 && d.regression ? { ...d, regression: { ...d.regression, flaky: 2 } } : d));
    const flaky = { ...metrics, devices, qa: { ...metrics.qa, regression: { ...metrics.qa.regression!, totals: { ...metrics.qa.regression!.totals, flaky: 2 } } } };
    serve(reelsSample, flaky);
    render(<HowWeTest />, { wrapper: MemoryRouter });
    const where = `Where: ${metrics.devices[0]!.device} (2).`;
    expect(await screen.findByText((_, el) => el?.tagName === 'P' && !!el.textContent?.includes(where))).toBeInTheDocument();
  });

  it('links each frame to its recording only once that recording has loaded', async () => {
    serve();
    const { container } = render(<HowWeTest />, { wrapper: MemoryRouter });
    await screen.findByRole('heading', { level: 3, name: 'On an iPhone' });
    const links = screen.getAllByRole('link', { name: 'Watch it' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(container.querySelector(link.getAttribute('href')!)).not.toBeNull();
  });

  it('links every layer of the pyramid to its recordings, and only to those that are there', async () => {
    const pyramidLinks = () =>
      within(screen.getByRole('list', { name: /from the top of the pyramid/ }))
        .queryAllByRole('link')
        .map((link) => `${link.textContent} ${link.getAttribute('href')}`);
    serve();
    const first = render(<HowWeTest />, { wrapper: MemoryRouter });
    await waitFor(() =>
      expect(pyramidLinks()).toEqual([
        'Watch it #reel-load',
        'Watch it #reel-live-site',
        'Watch it #reel-showcase',
        'Watch the unit tests #reel-unit',
        'Watch the API tests #reel-api',
      ]),
    );
    first.unmount();

    serve({ reels: reelsSample.reels.filter((reel) => reel.slug !== 'api' && reel.slug !== 'load') });
    render(<HowWeTest />, { wrapper: MemoryRouter });
    await waitFor(() =>
      expect(pyramidLinks()).toEqual(['Watch it #reel-live-site', 'Watch it #reel-showcase', 'Watch the unit tests #reel-unit']),
    );
  });

  it('has no links to recordings that are not there', { tags: ['negative'] }, async () => {
    serve({ reels: [] });
    render(<HowWeTest />, { wrapper: MemoryRouter });
    expect(await screen.findByText('The recordings appear after the next daily test run.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Watch it' })).toBeNull();
  });

  it('scrolls to the recording a link points at, once it has loaded', async () => {
    const scrolled: string[] = [];
    stubScroll(function (this: Element) {
      scrolled.push(this.id);
    });
    window.history.replaceState(null, '', '#reel-iphone');
    try {
      serve();
      render(<HowWeTest />, { wrapper: MemoryRouter });
      await screen.findByRole('heading', { level: 3, name: 'On an iPhone' });
      expect(scrolled).toEqual(['reel-iphone']);
    } finally {
      window.history.replaceState(null, '', window.location.pathname);
    }
  });

  it('does not scroll for other links on the page', async () => {
    const scroll = vi.fn();
    stubScroll(scroll);
    window.history.replaceState(null, '', '#how-relativity');
    try {
      serve();
      render(<HowWeTest />, { wrapper: MemoryRouter });
      await screen.findByRole('heading', { level: 3, name: 'On an iPhone' });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      window.history.replaceState(null, '', window.location.pathname);
    }
  });

  it('still explains everything when the report and recordings are missing', { tags: ['negative'] }, async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ error: 'not found' }, 404)));
    render(<HowWeTest />, { wrapper: MemoryRouter });
    expect(await screen.findByText('The recordings appear after the next daily test run.')).toBeInTheDocument();
    expect(await screen.findByText('Today’s results could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /Time dilation/ })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'See the test' }).length).toBeGreaterThan(3);
  });
});
