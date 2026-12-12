import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { fallbackContent } from '../../frontend/src/content/fallback';
import type { Degree, RunningStats } from '../../frontend/src/content/types';
import { usePageContent } from '../../frontend/src/hooks/usePageContent';
import { useRunningStats } from '../../frontend/src/hooks/useRunningStats';

// The background prefetch (prefetch.ts) can finish between a page's first render and its effect,
// most often on a slow phone. The first render then finds nothing cached, and the effect finds the
// content already there. Seen in CI as pages stuck on the loading spinner in WebKit.

const prefetched: Degree[] = [{ ...fallbackContent.education[0]!, degree: 'Prefetched in the background' }];
const prefetchedStats: RunningStats = { races: 7, totalMiles: 42.5, totalTime: '6:01:00', firstYear: 2019, lastYear: 2026, personalBests: [] };
const cache = vi.hoisted(() => ({ contentCalls: 0, statsCalls: 0 }));

vi.mock('../../frontend/src/content/cache', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../frontend/src/content/cache')>();
  return {
    ...original,
    // Empty for the first render's check, filled by the time the effect checks.
    cachedContent: () => (cache.contentCalls++ === 0 ? undefined : prefetched),
    cachedRunningStats: () => (cache.statsCalls++ === 0 ? undefined : prefetchedStats),
  };
});

function Probe() {
  const state = usePageContent('education');
  return <output>{state.status === 'ready' ? `${state.source}: ${state.data[0]?.degree}` : 'loading'}</output>;
}

function StatsProbe() {
  const stats = useRunningStats();
  return <output>{stats === undefined ? 'loading' : `${stats?.races} races`}</output>;
}

describe('useRunningStats when the prefetch lands between render and effect', () => {
  it('shows the prefetched stats instead of loading forever', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<StatsProbe />);

    expect(await screen.findByText('7 races')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('usePageContent when the prefetch lands between render and effect', () => {
  it('shows the prefetched content instead of loading forever', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<Probe />);

    expect(await screen.findByText('api: Prefetched in the background')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
