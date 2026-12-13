import { useState } from 'react';
import { updatedAt } from '../api/metrics';
import { SHOWCASE_URL, type Recording as RecordingData } from '../api/showcase';
import './TestVideo.css';

/**
 * One recording of tests running: its poster with a play button, then the video, and beside it the
 * tests it shows with their results. Until the visitor presses play the page shows only the poster:
 * the video element (and its address) only exists after that, because some browsers fetch a video
 * even with preload="none". The stage keeps its size either way, so the page never shifts.
 */
export function RecordingStage({ recording, describedBy, label = 'Play the recording' }: { recording: RecordingData; describedBy: string; label?: string }) {
  const [playing, setPlaying] = useState(false);
  const poster = `${SHOWCASE_URL}${recording.poster}`;
  const video = `${SHOWCASE_URL}${recording.video}`;
  return playing ? (
    <video controls autoPlay muted playsInline width={960} height={540} poster={poster} src={video} aria-describedby={describedBy}>
      <a href={video}>Download the recording</a>
    </video>
  ) : (
    <button type="button" className="test-video-play" onClick={() => setPlaying(true)} aria-describedby={describedBy}>
      <img src={poster} alt="" width={960} height={540} loading="lazy" />
      <span className="test-video-play-label">▶ {label}</span>
    </button>
  );
}

/** "Recorded …: 4 of 5 passed." and the list of tests, each with ✓ or ✕. */
export function RecordingTests({ recording, id }: { recording: RecordingData; id: string }) {
  const passed = recording.tests.filter((t) => t.status === 'passed').length;
  return (
    <div id={id}>
      <p className="metrics-muted">
        Recorded {updatedAt(recording.recordedAt)}: {passed} of {recording.tests.length} passed.
      </p>
      <ol className="test-video-tests">
        {recording.tests.map((t) => (
          <li key={t.title}>
            <span className={t.status === 'passed' ? 'status-passed' : 'status-failed'} role="img" aria-label={t.status}>
              {t.status === 'passed' ? '✓' : '✕'}
            </span>{' '}
            {t.title}
          </li>
        ))}
      </ol>
    </div>
  );
}
