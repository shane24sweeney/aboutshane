import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import einstein from '../assets/einstein-1921.webp';
import michelangelo from '../assets/michelangelo-1545.webp';
import { DATE, longDate } from '../api/history';
import { REPORT_URL, updatedAt, type Metrics } from '../api/metrics';
import { fetchReels, type Reel } from '../api/showcase';
import { RecordingStage, RecordingTests } from '../components/Recording';
import { FRAMES, INVARIANTS, SOURCE, TIME_TESTS, TMMI, flakeToday, framesMatrix, percent, pyramid, screensTested, type CellResult, type Rating } from '../content/qaStrategy';
import { useMetrics } from '../hooks/useMetrics';
import '../components/TestVideo.css';
import './Metrics.css';
import './HowWeTest.css';

// How we test: the strategy behind the quality dashboard, organised around three ideas from
// Einstein's 1905 papers, used as plain analogies: relativity (the same rules in every frame),
// time dilation (tests that bend time) and Brownian motion (reading flakiness as a rate). The live
// parts come from the daily report (metrics.json) and the daily recordings (reels.json), both on
// GitHub Pages, so they cost the site nothing to serve.

/** How the page names the day it shows: today, or a past day from the Test history. */
interface Day {
  /** "Today" or "On Fri, Dec 11, 2026", to start a sentence. */
  On: string;
  /** "today’s" or "that day’s". */
  dayS: string;
  /** "Today’s" or "That day’s". */
  DayS: string;
}

function dayFor(date: string | null): Day {
  return date ? { On: `On ${longDate(date)}`, dayS: 'that day’s', DayS: 'That day’s' } : { On: 'Today', dayS: 'today’s', DayS: 'Today’s' };
}

const RESULT_TEXT: Record<CellResult, string> = { passed: 'all passed', failed: 'failures', flaky: 'passed on a retry', skipped: 'skipped', none: 'not run here' };
const RESULT_ICON: Record<CellResult, string> = { passed: '✓', failed: '✕', flaky: '!', skipped: '–', none: '' };

/** Rules × frames, from the day's report. */
function FramesMatrix({ data, day }: { data: Metrics; day: Day }) {
  const matrix = framesMatrix(data.grid);
  return (
    <>
      <p>
        {day.On}, <b>{matrix.holding}</b> of {matrix.rows.length} test areas held in every frame they were checked in, across{' '}
        {matrix.checked} area-and-frame pairs. Each row below is a group of rules; each column is a frame; each cell is {day.dayS}
        result ({updatedAt(data.generatedAt)}).
      </p>
      <div className="metrics-scroll how-matrix" role="region" aria-label={`Rules by frame, ${day.On.toLowerCase()}`} tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Rules</th>
              {matrix.columns.map((column) => (
                <th scope="col" key={column}>
                  <span className="how-matrix-column">{column}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row, r) => (
              <tr key={row}>
                <th scope="row">{row}</th>
                {matrix.cells[r]!.map((cell, c) => (
                  <td key={c} className={`how-cell result-${cell.result}`} title={cell.result === 'none' ? undefined : `${row} · ${matrix.columns[c]}: ${cell.passed} passed, ${cell.failed} failed, ${cell.flaky} flaky`}>
                    {cell.result !== 'none' && (
                      <span role="img" aria-label={`${RESULT_TEXT[cell.result]} (${cell.passed + cell.failed + cell.flaky} tests)`}>
                        {RESULT_ICON[cell.result]}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="metrics-muted how-legend">
        <span className="status-passed">✓ all passed</span> · <span className="status-flaky">! passed on a retry</span> ·{' '}
        <span className="status-failed">✕ failures</span> · blank: not run in that frame (unit tests have no phone, for example)
      </p>
    </>
  );
}

type ReelsState = { status: 'loading' } | { status: 'ready'; reels: Reel[] } | { status: 'missing' };

function useReels(): ReelsState {
  const [state, setState] = useState<ReelsState>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let active = true;
    fetchReels(controller.signal)
      .then((reels) => active && setState(reels.length ? { status: 'ready', reels } : { status: 'missing' }))
      .catch(() => active && setState({ status: 'missing' }))
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, []);
  return state;
}

/** The recordings, from the daily run's reels.json. Loaded once for the page: the frames list links to them. */
function Reels({ state }: { state: ReelsState }) {
  // A link to one recording (#reel-iphone) can't scroll there on arrival, since it loads afterwards.
  const ready = state.status === 'ready';
  useEffect(() => {
    if (ready && window.location.hash.startsWith('#reel-')) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);
  if (state.status !== 'ready') {
    return (
      <p className="metrics-muted" data-testid="reels-empty">
        {state.status === 'loading' ? 'Loading the latest recordings…' : 'The recordings appear after the next daily test run.'}
      </p>
    );
  }
  return (
    <ul className="how-reels">
      {state.reels.map((reel) => (
        <li key={reel.slug} className="how-reel">
          <h3 id={`reel-${reel.slug}`}>{reel.title}</h3>
          <p className="metrics-muted">{reel.about}</p>
          <div className="test-video-stage">
            <RecordingStage recording={reel} describedBy={`reel-${reel.slug}-tests`} label={`Play: ${reel.title}`} />
          </div>
          <RecordingTests recording={reel} id={`reel-${reel.slug}-tests`} />
        </li>
      ))}
    </ul>
  );
}

function Noise({ data, day }: { data: Metrics; day: Day }) {
  const today = flakeToday(data);
  return (
    <>
      <p>
        {day.On}: <b>{today.flaky}</b> of {today.total.toLocaleString('en-US')} end-to-end tests passed only on a retry, a rate of{' '}
        <b>{percent(today.flaky / Math.max(today.total, 1))}</b>. Allowing for chance, the true rate is most likely between{' '}
        {percent(today.low)} and {percent(today.high)} (a 95% Wilson interval).
        {today.devices.length > 0 && <> Where: {today.devices.map((d) => `${d.device} (${d.flaky})`).join(', ')}.</>}
      </p>
    </>
  );
}

/** Today's tests as a pyramid: each layer's width is its share of the distinct tests. */
function Pyramid({ data, recorded, day }: { data: Metrics; recorded: Set<string>; day: Day }) {
  const { layers, holds } = pyramid(data);
  const widest = Math.max(...layers.map((layer) => layer.tests ?? 0), 1);
  return (
    <>
      <ol className="how-pyramid" aria-label={`${day.DayS} tests, from the top of the pyramid to its base`}>
        {layers.map((layer, i) => (
          <li key={layer.name} className={`how-layer how-layer-${i}`}>
            <span className="how-layer-bar" aria-hidden="true" style={{ width: `${Math.max(((layer.tests ?? 0) / widest) * 100, 22)}%` }}>
              {layer.name}
            </span>
            <span className="how-layer-text">
              <b>{layer.name}</b>:{' '}
              {layer.tests === null ? (
                'counted from the next daily run'
              ) : (
                <>
                  {layer.tests.toLocaleString('en-US')} {layer.name === 'Load' ? 'user actions' : 'tests'}
                  {layer.runs !== null && layer.runs !== layer.tests && (
                    <>
                      {' '}
                      · {layer.runs.toLocaleString('en-US')} {layer.name === 'Load' ? 'timed requests' : 'runs'}
                      {layer.devices ? ` on ${layer.devices} browsers and devices` : ''}
                    </>
                  )}
                </>
              )}
              <span className="metrics-muted"> {layer.what}.</span>
              {layer.reels
                .filter((reel) => recorded.has(reel.slug))
                .map((reel) => (
                  <span key={reel.slug}>
                    {' '}
                    <a href={`#reel-${reel.slug}`}>{reel.label}</a>
                  </span>
                ))}
            </span>
          </li>
        ))}
      </ol>
      <p>
        {holds === null
          ? `Whether ${day.dayS} counts make a pyramid shows once every layer has reported.`
          : holds
            ? 'Counting each test once, the shape holds: every layer has no more tests than the one beneath it.'
            : `${day.On} a layer has more tests than the one beneath it: the shape is top-heavy, worth correcting.`}{' '}
        Counted by runs it looks different: every end-to-end test runs on each browser and device, so the top layers run most
        often. That is on purpose: how the site behaves across devices is what it sets out to show.
      </p>
    </>
  );
}

const RATING_CLASS: Record<Rating, string> = {
  'In place': 'status-passed',
  Largely: 'status-passed',
  Partly: 'status-flaky',
  'Not yet': 'status-failed',
  'Not applicable': 'metrics-muted',
};

/** TMMi's process areas, rated against this project, with the evidence for each. */
function Tmmi() {
  return (
    <>
      <p>
        TMMi (the Test Maturity Model integration) describes five levels of testing maturity, each with its process areas.
        Below, each area at levels 2 to 5 is rated against this project, with its evidence. <b>This is a self-assessment</b>,
        not an appraisal by an accredited TMMi assessor, and a one-person project has no test team to assess at level 3.
      </p>
      <p>
        In short: <b>level 2 (Managed) is largely in place</b>, the technical parts of <b>level 3 (Defined)</b> are in place,
        <b> level 4 (Measured)</b> is partly there, and <b>level 5 (Optimization)</b> has its first practices. Level 1, Initial,
        is where testing is ad hoc.
      </p>
      <div className="metrics-scroll how-tmmi" role="region" aria-label="TMMi self-assessment" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Level</th>
              <th scope="col">Process area</th>
              <th scope="col">Rating</th>
              <th scope="col">Evidence</th>
            </tr>
          </thead>
          <tbody>
            {TMMI.flatMap(({ level, name, areas }) =>
              areas.map(({ area, rating, evidence }, i) => (
                <tr key={area}>
                  {i === 0 && (
                    <th scope="rowgroup" rowSpan={areas.length}>
                      {level}. {name}
                    </th>
                  )}
                  <th scope="row">{area}</th>
                  <td className={`how-rating ${RATING_CLASS[rating]}`}>{rating}</td>
                  <td>{evidence}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function HowWeTest() {
  // ?date=YYYY-MM-DD shows that day's results, from the Test history, instead of today's.
  const [params] = useSearchParams();
  const asked = params.get('date');
  const date = asked && DATE.test(asked) ? asked : null;
  const day = dayFor(date);
  const state = useMetrics(date);
  const data = state.status === 'ready' ? state.data : null;
  const reels = useReels();
  const recorded = new Set(reels.status === 'ready' ? reels.reels.map((reel) => reel.slug) : []);
  return (
    <div className="metrics-page how-page">
      <h1>How we test</h1>
      <p className="metrics-lede">
        The strategy behind the <Link to="/metrics">quality dashboard</Link>, told with three ideas from Einstein’s 1905
        papers. They are analogies, not physics: each stands for testing this site really does, with today’s numbers where
        there are some.
      </p>

      {date && (
        <p className="how-past" role="status">
          Showing the results of <b>{longDate(date)}</b>, kept in the <Link to={`/test-history#run-${date}`}>Test history</Link>.
          The recordings are always the latest. <Link to="/how-we-test">Back to today</Link>
        </p>
      )}

      <div className="how-quotes" role="group" aria-label="Two quotes">
        <figure className="how-quote">
          <img className="how-portrait" src={einstein} alt="Albert Einstein in 1921" width={180} height={180} />
          <blockquote>
            <p>Life is like riding a bicycle. To keep your balance, you must keep moving.</p>
          </blockquote>
          <figcaption>
            Albert Einstein, in a letter to his son Eduard, 1930 (a common translation of his German).
            <small>Photograph: Ferdinand Schmutzer, Vienna, 1921. Public domain.</small>
          </figcaption>
        </figure>
        <figure className="how-quote">
          <img className="how-portrait" src={michelangelo} alt="Michelangelo, in a portrait of about 1545" width={180} height={180} />
          <blockquote lang="it">
            <p>
              Ancora imparo. <span lang="en">(I am still learning.)</span>
            </p>
          </blockquote>
          <figcaption>
            Traditionally attributed to Michelangelo, at 87. No record of him saying it survives; the same words title
            Goya’s late drawing <i lang="es">Aún aprendo</i>.
            <small>Portrait: attributed to Daniele da Volterra, about 1545. Public domain.</small>
          </figcaption>
        </figure>
      </div>

      <section className="metrics-card" aria-labelledby="how-relativity">
        <h2 id="how-relativity">1. Relativity: the same rules in every frame</h2>
        <p>
          Special relativity starts from one principle: the laws of physics are the same for every observer, whatever their
          frame of reference. This site is tested the same way. A <b>frame</b> is where the site runs; a <b>rule</b> is what
          must hold in every one of them. The test suite is the grid of rules × frames, and a failure always reads the same
          way: one rule broke in one frame.
        </p>
        <div className="how-two">
          <div>
            <h3>Frames</h3>
            <ul className="how-list">
              {FRAMES.map((frame) => (
                <li key={frame.name}>
                  <b>{frame.name}.</b> {frame.counted && data ? screensTested(data.devices) : frame.examples}
                  {/* Only once its recording is there to jump to. */}
                  {frame.reel && recorded.has(frame.reel) && (
                    <>
                      {' '}
                      <a href={`#reel-${frame.reel}`}>Watch it</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Rules</h3>
            <ul className="how-list">
              {INVARIANTS.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        </div>
        <h3>{day.DayS} grid</h3>
        {data ? (
          <FramesMatrix data={data} day={day} />
        ) : (
          <p className="metrics-muted">{state.status === 'loading' ? `Loading ${day.dayS} results…` : `${day.DayS} results could not be loaded.`}</p>
        )}
      </section>

      <section className="metrics-card" aria-labelledby="how-pyramid">
        <h2 id="how-pyramid">2. The test automation pyramid</h2>
        <p>
          Many fast, focused tests at the base; fewer, slower tests that see the whole system towards the top. A failure low
          down points straight at its cause; one at the top proves the parts work together. Each layer below counts its tests
          once, then how many times they ran {date ? 'that day' : 'today'}.
        </p>
        {data ? (
          <Pyramid data={data} recorded={recorded} day={day} />
        ) : (
          <p className="metrics-muted">{state.status === 'loading' ? `Loading ${day.dayS} numbers…` : `${day.DayS} numbers could not be loaded.`}</p>
        )}
      </section>

      <section className="metrics-card" aria-labelledby="how-reels">
        <h2 id="how-reels">3. Watch it run</h2>
        <p className="metrics-muted">
          Short recordings made every day by the daily test run, one for each kind of testing, slowed down so you can follow
          along. Each check is captioned with its name and then its result; a failure would show as a failure. Nothing downloads
          until you press play.
        </p>
        <Reels state={reels} />
      </section>

      <section className="metrics-card" aria-labelledby="how-time">
        <h2 id="how-time">4. Time dilation: tests that bend time</h2>
        <p>
          In relativity, clocks run at different rates for different observers. Many bugs only appear at a certain speed or
          time, so these tests change how time passes for the page instead of waiting for it.
        </p>
        <ul className="how-list">
          {TIME_TESTS.map((test) => (
            <li key={test.file + test.how}>
              <b>{test.how}.</b> {test.what}{' '}
              <a href={`${SOURCE}${test.file}`} target="_blank" rel="noreferrer">
                See the test
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="metrics-card" aria-labelledby="how-noise">
        <h2 id="how-noise">5. Brownian motion: reading the noise</h2>
        <p>
          Einstein explained the random jiggling of pollen grains in water, and used its statistics to show molecules are real.
          A flaky test is that kind of noise: it fails now and then for reasons outside the code under test. One retry that
          passes proves little; counting retries across thousands of runs gives a rate, and a rate points to a cause. Two
          causes found this way were fixed in December 2026: pages that could stay on their loading spinner, and Firefox’s
          driver losing a page load.
        </p>
        {data ? <Noise data={data} day={day} /> : null}
      </section>

      <section className="metrics-card" aria-labelledby="how-cause">
        <h2 id="how-cause">6. Finding the cause</h2>
        <p>
          When a test fails only after other tests have run, something earlier left state behind. The{' '}
          <Link to="/metrics#heavy-pill">Heavy Pill method on the dashboard</Link> shows how the culprit is found by halving the
          suspects, and <code>npm run find-polluter</code> does it for the unit, end-to-end and API suites.
        </p>
      </section>

      <section className="metrics-card" aria-labelledby="how-tmmi">
        <h2 id="how-tmmi">7. Test maturity: a TMMi self-assessment</h2>
        <Tmmi />
      </section>

      <section className="metrics-card" aria-labelledby="how-moving">
        <h2 id="how-moving">8. Keep moving, keep learning</h2>
        <p>
          None of this is done once. Every day the whole suite runs against a fresh build of the site, and the smoke tests
          against the live site. Every failure, flaky retry or polluting test is a lesson that becomes a new test. In the words of the two quotes at the top: keep moving, and keep learning.
        </p>
        <p>
          <Link to="/metrics">Today’s quality dashboard</Link> · <Link to="/test-history">Every past day’s results</Link> ·{' '}
          <a href={REPORT_URL} target="_blank" rel="noreferrer">
            The full daily report
          </a>{' '}
          ·{' '}
          <a href={`${SOURCE}docs/testing.md`} target="_blank" rel="noreferrer">
            The testing guide
          </a>
        </p>
      </section>
    </div>
  );
}

export default HowWeTest;
