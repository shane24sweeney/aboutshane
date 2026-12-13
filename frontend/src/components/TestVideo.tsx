import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { fetchShowcase, type Recording } from '../api/showcase';
import { RecordingStage, RecordingTests } from './Recording';
import './TestVideo.css';

type State = { status: 'loading' } | { status: 'ready'; showcase: Recording } | { status: 'missing' };

/**
 * A recording of a few end-to-end tests running in Chrome, made each morning by the daily workflow
 * and served from GitHub Pages. The How we test page has the other recordings.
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

  return (
    <section className="metrics-card" aria-labelledby="metrics-video">
      <h2 id="metrics-video">Watch the tests run</h2>
      <p className="metrics-muted">
        A recording of {showcase ? showcase.tests.length : 'a few'} end-to-end tests running in Chrome, made each morning by the
        daily test run, slowed down so you can follow along. Each one is captioned with its name, then its result.{' '}
        <Link to="/how-we-test">More recordings: phones, Firefox, accessibility, security →</Link>
      </p>
      <div className="test-video-layout">
        <div className="test-video-stage">
          {showcase ? (
            <RecordingStage recording={showcase} describedBy="metrics-video-tests" />
          ) : (
            <p className="test-video-empty">
              {state.status === 'loading' ? 'Loading the latest recording…' : 'The recording appears after the next daily test run.'}
            </p>
          )}
        </div>
        {showcase ? <RecordingTests recording={showcase} id="metrics-video-tests" /> : <div id="metrics-video-tests" />}
      </div>
    </section>
  );
}

export default TestVideo;
