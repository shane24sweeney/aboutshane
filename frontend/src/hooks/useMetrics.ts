import { useEffect, useState } from 'react';
import { fetchMetrics, METRICS_TIMEOUT_MS, type Metrics } from '../api/metrics';

export type MetricsState = { status: 'loading' } | { status: 'ready'; data: Metrics } | { status: 'error' };

/** The daily report (metrics.json), fetched once per page view; 'error' if it fails or is too slow. */
export function useMetrics(): MetricsState {
  const [state, setState] = useState<MetricsState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), METRICS_TIMEOUT_MS);
    let active = true;
    fetchMetrics(controller.signal)
      .then((data) => active && setState({ status: 'ready', data }))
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
