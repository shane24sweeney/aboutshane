import type { ContentByPage, ContentPage, RunningStats } from '../content/types';

/**
 * Give up on the API after this long and show the bundled copy instead. A fresh Lambda (the first
 * request after a deploy took 3.9 s on 2026-12-14) is worth waiting for: the API has the live
 * figures, the bundled copy only the written ones.
 */
export const CONTENT_TIMEOUT_MS = 5000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Cheap shape checks so a bad response falls back instead of crashing a page. */
const looksValid: { [P in ContentPage]: (value: unknown) => boolean } = {
  profile: (value) => isObject(value) && typeof value.name === 'string' && Array.isArray(value.strengths),
  about: (value) => isObject(value) && typeof value.essay === 'string',
  resume: (value) => Array.isArray(value) && value.every((entry) => isObject(entry) && Array.isArray(entry.highlights)),
  testimonials: (value) => Array.isArray(value) && value.every((entry) => isObject(entry) && typeof entry.name === 'string'),
  education: (value) =>
    Array.isArray(value) &&
    value.every((entry) => isObject(entry) && typeof entry.degree === 'string' && isObject(entry.campus)),
  charity: (value) => Array.isArray(value) && value.every((entry) => isObject(entry) && typeof entry.title === 'string'),
  running: (value) =>
    isObject(value) &&
    isObject(value.profile) &&
    Array.isArray(value.races) &&
    value.races.every(
      (race) =>
        isObject(race) &&
        typeof race.event === 'string' &&
        typeof race.place === 'number' &&
        typeof race.lat === 'number' &&
        typeof race.lng === 'number',
    ),
};

export async function fetchContent<P extends ContentPage>(page: P, signal: AbortSignal): Promise<ContentByPage[P]> {
  const response = await fetch(`/api/content/${page}`, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`GET /api/content/${page} returned ${response.status}`);
  const body: unknown = await response.json();
  if (!looksValid[page](body)) throw new Error(`GET /api/content/${page} returned unexpected data`);
  return body as ContentByPage[P];
}

const looksLikeRunningStats = (value: unknown): value is RunningStats =>
  isObject(value) &&
  typeof value.races === 'number' &&
  typeof value.totalMiles === 'number' &&
  typeof value.totalTime === 'string' &&
  Array.isArray(value.personalBests) &&
  value.personalBests.every(
    (best) => isObject(best) && typeof best.distance === 'string' && typeof best.time === 'string' && typeof best.event === 'string',
  );

/** Totals and personal bests for the running page, worked out by the API from the race history. */
export async function fetchRunningStats(signal: AbortSignal): Promise<RunningStats> {
  const response = await fetch('/api/content/running/stats', { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`GET /api/content/running/stats returned ${response.status}`);
  const body: unknown = await response.json();
  if (!looksLikeRunningStats(body)) throw new Error('GET /api/content/running/stats returned unexpected data');
  return body;
}
