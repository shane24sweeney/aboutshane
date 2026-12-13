import { useEffect, useState } from 'react';
import { fetchRuns, type Run } from '../api/history';
import { METRICS_TIMEOUT_MS } from '../api/metrics';

export type RunsState = { status: 'loading' } | { status: 'ready'; runs: Run[] } | { status: 'error' };

/** Every daily run kept in the Test history (runs/index.json), fetched once per page view. */
export function useRuns(): RunsState {
  const [state, setState] = useState<RunsState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), METRICS_TIMEOUT_MS);
    let active = true;
    fetchRuns(controller.signal)
      .then((runs) => active && setState({ status: 'ready', runs }))
      .catch(() => active && setState({ status: 'error' }))
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);
  return state;
}
