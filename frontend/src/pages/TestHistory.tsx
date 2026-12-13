import { useEffect } from 'react';
import { Link } from 'react-router';
import { longDate, type Run, type RunStatus } from '../api/history';
import { REPORT_URL } from '../api/metrics';
import { useRuns } from '../hooks/useRuns';
import './Metrics.css';
import './TestHistory.css';

// Test history: every daily test run's results, kept for good (scripts/test-report/archive.mjs), so
// any figure on the site can be checked against the run that produced it. Read from GitHub Pages,
// like the rest of the report, so it costs the site nothing to serve.

const RESULT: Record<RunStatus, { icon: string; text: string }> = {
  healthy: { icon: '✓', text: 'All passed' },
  attention: { icon: '✕', text: 'Failures' },
  incomplete: { icon: '!', text: 'Incomplete' },
};

const number = (value: number | null) => (value === null ? '–' : value.toLocaleString('en-US'));
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** Checks per day, oldest on the left, each column in its day's result colour. The table below has the figures. */
function Trend({ runs }: { runs: Run[] }) {
  const days = [...runs].reverse();
  const most = Math.max(...days.map((run) => run.checks ?? 0), 1);
  return (
    <figure className="history-trend">
      <ol aria-hidden="true">
        {days.map((run) => (
          <li key={run.date} title={`${shortDate(run.date)}: ${number(run.checks)} checks, ${RESULT[run.status].text.toLowerCase()}`}>
            <span className={`history-column trend-${run.status}`} style={{ height: `${((run.checks ?? 0) / most) * 100}%` }} />
          </li>
        ))}
      </ol>
      <figcaption className="metrics-muted">
        Checks run each day, {shortDate(days[0]!.date)} to {shortDate(days[days.length - 1]!.date)}: {number(days[0]!.checks)} on the first
        day, {number(days[days.length - 1]!.checks)} on the latest.
      </figcaption>
      <p className="metrics-key">
        <span><i className="trend-healthy" />All passed</span>
        <span><i className="trend-attention" />Failures</span>
        <span><i className="trend-incomplete" />Incomplete</span>
      </p>
    </figure>
  );
}

function RunsTable({ runs, target }: { runs: Run[]; target: string }) {
  return (
    <div className="metrics-scroll" role="region" aria-label="Every daily run" tabIndex={0}>
      <table className="history-table">
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Result</th>
            <th scope="col">Checks passed</th>
            <th scope="col">Flaky</th>
            <th scope="col">Skipped</th>
            <th scope="col">Devices</th>
            <th scope="col">Coverage</th>
            <th scope="col">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.date} id={`run-${run.date}`} className={target === `run-${run.date}` ? 'history-target' : undefined}>
              <th scope="row">{longDate(run.date)}</th>
              <td className={`history-result tone-${run.status}`}>
                <span aria-hidden="true">{RESULT[run.status].icon}</span> {RESULT[run.status].text}
              </td>
              <td>
                {run.checksPassed !== null && run.checks !== null && run.checksPassed !== run.checks
                  ? `${number(run.checksPassed)} of ${number(run.checks)}`
                  : number(run.checksPassed ?? run.checks)}
              </td>
              <td>{number(run.flaky)}</td>
              <td>{number(run.skipped)}</td>
              <td>{number(run.devices)}</td>
              <td>{run.coverage === null ? '–' : `${run.coverage.toFixed(1)}%`}</td>
              <td className="history-links">
                {run.detail && <Link to={`/how-we-test?date=${run.date}`}>That day’s figures</Link>}
                {run.run && (
                  <a href={run.run} target="_blank" rel="noreferrer">
                    Run and reports
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TestHistory() {
  const state = useRuns();
  const ready = state.status === 'ready' && state.runs.length > 0;

  // A link to one day (/test-history#run-2026-12-11) scrolls to it once the list has loaded.
  useEffect(() => {
    if (!ready || !window.location.hash.startsWith('#run-')) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [ready]);

  return (
    <div className="metrics-page history-page">
      <h1>Test history</h1>
      <p className="metrics-lede">
        Every daily test run’s results, kept for good, so any figure on this site can be checked against the run that
        produced it. Each day links to its figures on <Link to="/how-we-test">How we test</Link>, and to its GitHub Actions
        run, where its full reports can be downloaded for 90 days. The earliest days kept only their headline numbers.
      </p>

      {state.status === 'loading' && <p className="metrics-muted">Loading the test history…</p>}
      {state.status === 'error' && (
        <p className="metrics-muted">
          The test history could not be loaded. Today’s results are on the <Link to="/metrics">quality dashboard</Link>.
        </p>
      )}
      {state.status === 'ready' && !ready && <p className="metrics-muted">The first day appears after the next daily test run.</p>}
      {ready && (
        <>
          <section className="metrics-card" aria-labelledby="history-trend">
            <h2 id="history-trend">
              {state.runs.length} {state.runs.length === 1 ? 'day' : 'days'} kept
            </h2>
            <Trend runs={state.runs} />
          </section>
          <section className="metrics-card" aria-labelledby="history-runs">
            <h2 id="history-runs">Every day</h2>
            <RunsTable runs={state.runs} target={window.location.hash.slice(1)} />
          </section>
        </>
      )}

      <p className="metrics-links">
        <Link to="/metrics">Today’s quality dashboard</Link>
        <a href={REPORT_URL} target="_blank" rel="noreferrer">
          The full daily report
        </a>
      </p>
    </div>
  );
}

export default TestHistory;
