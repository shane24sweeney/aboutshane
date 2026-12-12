import { useEffect, useState } from 'react';
import { fetchShowcase, SHOWCASE_URL, type Showcase } from '../api/showcase';
import { updatedAt } from '../api/metrics';
import './TestVideo.css';

type State = { status: 'loading' } | { status: 'ready'; showcase: Showcase } | { status: 'missing' };

/**
 * A recording of a few end-to-end tests running, made each morning by the daily workflow and
 * served from GitHub Pages. Nothing is downloaded until the visitor presses play (preload="none"),
 * and the stage keeps its size whether or not the recording loads, so the page never shifts.
 */
function TestVideo() {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let active = true;
    fetchShowcase(controller.signal)
      .then((showcase) => active && setState({ status: 'ready', showcase }))
      .catch(() => active && setState({ status: 'missing' }))
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);

  const showcase = state.status === 'ready' ? state.showcase : null;
  const passed = showcase?.tests.filter((t) => t.status === 'passed').length ?? 0;

  return (
    <section className="metrics-card" aria-labelledby="metrics-video">
      <h2 id="metrics-video">Watch the tests run</h2>
      <p className="metrics-muted">
        A recording of {showcase ? showcase.tests.length : 'a few'} end-to-end tests running in Chrome, made each morning by the
        daily test run, slowed down so you can follow along. Each one is captioned with its name, then its result.
      </p>
      <div className="test-video-layout">
        <div className="test-video-stage">
          {showcase ? (
            <video
              controls
              muted
              playsInline
              preload="none"
              width={960}
              height={540}
              poster={`${SHOWCASE_URL}${showcase.poster}`}
              src={`${SHOWCASE_URL}${showcase.video}`}
              aria-describedby="metrics-video-tests"
            >
              <a href={`${SHOWCASE_URL}${showcase.video}`}>Download the recording</a>
            </video>
          ) : (
            <p className="test-video-empty">
              {state.status === 'loading' ? 'Loading the latest recording…' : 'The recording appears after the next daily test run.'}
            </p>
          )}
        </div>
        <div id="metrics-video-tests">
          {showcase && (
            <>
              <p className="metrics-muted">
                Recorded {updatedAt(showcase.recordedAt)}: {passed} of {showcase.tests.length} passed.
              </p>
              <ol className="test-video-tests">
                {showcase.tests.map((t) => (
                  <li key={t.title}>
                    <span className={t.status === 'passed' ? 'status-passed' : 'status-failed'} role="img" aria-label={t.status}>
                      {t.status === 'passed' ? '✓' : '✕'}
                    </span>{' '}
                    {t.title}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export default TestVideo;
