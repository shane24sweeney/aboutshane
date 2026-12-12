import { REPORT_URL } from './metrics';

/**
 * The daily recording of a few end-to-end tests running (tests/e2e/showcase), published with the
 * report on GitHub Pages. Served from there, not by the site, so it adds nothing to hosting costs.
 */
export const SHOWCASE_URL = `${REPORT_URL}showcase/`;

export interface Showcase {
  recordedAt: string;
  /** File names, relative to SHOWCASE_URL. */
  video: string;
  poster: string;
  tests: { title: string; status: 'passed' | 'failed'; durationMs: number }[];
}

const safeFile = (name: unknown): name is string => typeof name === 'string' && /^[a-z0-9-]+\.(webm|mp4|jpg|png)$/.test(name);

export async function fetchShowcase(signal?: AbortSignal): Promise<Showcase> {
  const response = await fetch(`${SHOWCASE_URL}showcase.json`, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(`showcase.json: ${response.status}`);
  const body = (await response.json()) as Partial<Showcase>;
  // Only plain file names in the same folder, so the page never loads a video from anywhere else.
  if (!safeFile(body.video) || !safeFile(body.poster) || !Array.isArray(body.tests) || typeof body.recordedAt !== 'string') {
    throw new Error('showcase.json: unexpected format');
  }
  const tests = body.tests.filter(
    (t): t is Showcase['tests'][number] => typeof t?.title === 'string' && (t.status === 'passed' || t.status === 'failed') && typeof t.durationMs === 'number',
  );
  return { recordedAt: body.recordedAt, video: body.video, poster: body.poster, tests };
}
