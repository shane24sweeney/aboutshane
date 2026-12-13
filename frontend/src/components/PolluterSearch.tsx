import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import type { HeavyPillCoverage } from '../api/metrics';
import { describeTests, weighings, type Weighing } from '../content/polluterSearch';
// Ships with the page, so the placeholder below has the stage's size and nothing shifts later.
import './PolluterSearch3D.css';

// three.js loads with the page's other 3D view, only when this page does.
const PolluterSearch3D = lazy(() => import('./PolluterSearch3D'));

const STEP_MS = 1800;
const HOLD_MS = 4500;

function stepText(total: number, polluter: number, steps: Weighing[], step: number) {
  const weighing = steps[step];
  if (!weighing) {
    return {
      title: `Found it: test ${polluter}, in ${steps.length} runs`,
      detail: `${total} tests take log₂ ${total} = ${Math.log2(total)} halvings. Each takes one run, or two when the first half passes and the second is run to make sure the polluter acts alone. Checking one test at a time could take up to ${total} runs.`,
    };
  }
  const { group, suspects, failed } = weighing;
  const left = suspects.length - group.length;
  return {
    title: `Run ${step + 1} of ${steps.length}: ${describeTests(group)}, then the victim`,
    detail: failed
      ? `The victim failed, so the polluter is one of these ${group.length === 1 ? 'tests: this one' : `${group.length}`}.`
      : `The victim passed, so the polluter isn't among them: ${left === 1 ? 'one suspect is' : `${left} suspects are`} left.`,
  };
}

/**
 * The Metrics page's explainer for the polluter search (`npm run find-polluter`): the Heavy Pill
 * puzzle applied to tests, as a 3D animation with the same steps in words and buttons to step through.
 * The worked example: 32 tests, one of which (test 23) leaves behind state that breaks the victim.
 */
function PolluterSearch({ total = 32, polluter = 23, coverage }: { total?: number; polluter?: number; coverage?: HeavyPillCoverage | null }) {
  const steps = useMemo(() => weighings(total, polluter), [total, polluter]);
  const [reduceMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [playing, setPlaying] = useState(!reduceMotion);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!playing) return;
    const done = step >= steps.length;
    const timer = setTimeout(() => setStep(done ? 0 : step + 1), done ? HOLD_MS : STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, step, steps.length]);

  const go = (to: number) => {
    setPlaying(false);
    setStep(Math.max(0, Math.min(steps.length, to)));
  };
  const { title, detail } = stepText(total, polluter, steps, step);

  return (
    <section className="metrics-card" id="heavy-pill" aria-labelledby="metrics-polluter">
      <h2 id="metrics-polluter">Finding a polluting test: the Heavy Pill method</h2>
      <p className="metrics-muted">
        The puzzle: one of 20 bottles holds heavier pills, and you may use the scale once. Weigh a mix from many bottles at
        once, and the one result tells you which bottle it is. Here, the bottles are tests and one run is one weighing.
      </p>
      <div className="pollute-layout">
        <Suspense fallback={<div className="grid3d pollute3d" />}>
          <PolluterSearch3D total={total} polluter={polluter} steps={steps} step={step} />
        </Suspense>
        <div>
          {/* Announced when the visitor steps through; not every 2 seconds while it plays itself. */}
          <p className="pollute-step" aria-live={playing ? 'off' : 'polite'} data-testid="polluter-step">
            <strong>{title}</strong>
            {detail}
          </p>
          <div className="pollute-controls">
            <button type="button" onClick={() => go(step - 1)} disabled={step === 0}>
              Back
            </button>
            <button type="button" onClick={() => go(step + 1)} disabled={step >= steps.length}>
              Next
            </button>
            <button type="button" onClick={() => setPlaying(!playing)}>
              {playing ? 'Pause' : 'Play'}
            </button>
            <button type="button" onClick={() => go(0)}>
              Start over
            </button>
          </div>
          <details>
            <summary>Every run in this example</summary>
            <ol className="pollute-steps">
              {steps.map((w, i) => (
                <li key={i} aria-current={i === step ? 'step' : undefined}>
                  {describeTests(w.group)} → victim {w.failed ? 'failed' : 'passed'}
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>
      <h3 className="h6 mt-4">How it's used on this site</h3>
      <p className="metrics-muted">
        A polluting test leaves something behind, such as a cached response, a mock or timer it didn't put back, saved
        storage or a changed Spring bean, and a later test (the victim) fails only when it runs after it. The CI
        report shows the victim, not the culprit. <code>npm run find-polluter</code> runs groups of earlier tests before
        the victim and halves the suspects each time, so it finds one polluter among 1,000 tests in 10 halvings, 20 runs
        at most, instead of up to 1,000. When two tests only cause the failure together, it narrows down to that pair.
      </p>
      <ul className="pollute-uses">
        <li>
          <strong>UI unit tests (Vitest):</strong> earlier tests in the victim's file, which share its module state.
        </li>
        <li>
          <strong>End-to-end tests (Playwright):</strong> earlier tests on the same device, run one at a time in their usual
          order, for state kept in the test worker or the server.
        </li>
        <li>
          <strong>API tests (JUnit):</strong> earlier test methods in the same JVM, where Spring shares one application
          context between test classes.
        </li>
      </ul>
      <h3 className="h6 mt-4">Its own code coverage</h3>
      <p className="metrics-muted">
        The finder and this explainer are measured on their own (<code>npm run test:coverage:heavy-pill</code>), apart from
        the rest of the site, and every pull request fails if any statement, branch or function of them goes untested.
      </p>
      {coverage && (
        <dl className="pollute-coverage" aria-label="Code coverage of the Heavy Pill method, in the latest daily run">
          {(['statements', 'branches', 'functions', 'lines'] as const).map((key) => (
            <div key={key}>
              <dt>{key[0]!.toUpperCase() + key.slice(1)}</dt>
              <dd>
                <strong>{Math.floor(coverage[key].pct)}%</strong> {coverage[key].covered} of {coverage[key].total}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

export default PolluterSearch;
