import { REPORT_URL } from './metrics';

/**
 * The daily recordings of tests running (tests/e2e/showcase), published with the report on GitHub
 * Pages. Served from there, not by the site, so they add nothing to hosting costs.
 * showcase.json is the desktop recording (Metrics page); reels.json lists every recording (How we
 * test page).
 */
export const SHOWCASE_URL = `${REPORT_URL}showcase/`;

export interface Recording {
  recordedAt: string;
  /** File names, relative to SHOWCASE_URL. */
  video: string;
  poster: string;
  tests: { title: string; status: 'passed' | 'failed'; durationMs: number }[];
}

export interface Reel extends Recording {
  slug: string;
  title: string;
  about: string;
}

const safeFile = (name: unknown): name is string => typeof name === 'string' && /^[a-z0-9-]+\.(webm|mp4|jpg|png)$/.test(name);

/** A recording as published, or null if anything about it is off. */
function readRecording(body: Partial<Recording> | null | undefined): Recording | null {
  // Only plain file names in the same folder, so the page never loads a video from anywhere else.
  if (!body || !safeFile(body.video) || !safeFile(body.poster) || !Array.isArray(body.tests) || typeof body.recordedAt !== 'string') return null;
  const tests = body.tests.filter(
    (t): t is Recording['tests'][number] => typeof t?.title === 'string' && (t.status === 'passed' || t.status === 'failed') && typeof t.durationMs === 'number',
  );
  return { recordedAt: body.recordedAt, video: body.video, poster: body.poster, tests };
}

async function fetchJson(file: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(`${SHOWCASE_URL}${file}`, { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return response.json();
}

/** The desktop recording, shown on the Metrics page. */
export async function fetchShowcase(signal?: AbortSignal): Promise<Recording> {
  const recording = readRecording((await fetchJson('showcase.json', signal)) as Partial<Recording>);
  if (!recording) throw new Error('showcase.json: unexpected format');
  return recording;
}

/** Every recording, in the page's order. Any that are malformed are left out. */
export async function fetchReels(signal?: AbortSignal): Promise<Reel[]> {
  const body = (await fetchJson('reels.json', signal)) as { reels?: unknown } | null;
  if (!Array.isArray(body?.reels)) throw new Error('reels.json: unexpected format');
  return (body.reels as Partial<Reel>[]).flatMap((raw) => {
    const recording = readRecording(raw);
    const { slug, title, about } = raw ?? {};
    const ok = recording && typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug) && typeof title === 'string' && typeof about === 'string';
    return ok ? [{ ...recording, slug, title, about }] : [];
  });
}
