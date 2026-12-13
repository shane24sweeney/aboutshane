import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PolluterSearch from '../../frontend/src/components/PolluterSearch';

// The Metrics page's Heavy Pill explainer: it plays itself, step by step, unless the visitor asks for
// less motion, and the buttons step through the same runs. (The 3D view is a stand-in, see setup.ts.)

const step = () => screen.getByTestId('polluter-step');
const button = (name: string) => screen.getByRole('button', { name });

function reducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reduce && query === '(prefers-reduced-motion: reduce)', media: query }));
}

/** Renders it and waits for the lazily loaded 3D view (here the stand-in) to replace its placeholder. */
async function show(props: Parameters<typeof PolluterSearch>[0] = {}) {
  render(<PolluterSearch {...props} />);
  await screen.findByTestId('polluter-search-3d');
}

describe('the Heavy Pill explainer', () => {
  it('plays through all 8 runs of the example, holds on the answer, then starts again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    expect(step()).toHaveTextContent("Run 1 of 8: tests 1–16, then the victimThe victim passed, so the polluter isn't among them");
    expect(step()).toHaveTextContent('16 suspects are left.');
    expect(step()).toHaveAttribute('aria-live', 'off');
    expect(button('Pause')).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(1800));
    expect(step()).toHaveTextContent('Run 2 of 8: tests 17–32, then the victimThe victim failed, so the polluter is one of these 16.');

    // Each step's timer starts once the last one has drawn, so they're advanced one at a time.
    for (let i = 0; i < 6; i += 1) await act(() => vi.advanceTimersByTimeAsync(1800));
    expect(step()).toHaveTextContent('Run 8 of 8: test 23, then the victimThe victim failed, so the polluter is one of these tests: this one.');
    await act(() => vi.advanceTimersByTimeAsync(1800));
    expect(step()).toHaveTextContent('Found it: test 23, in 8 runs32 tests take log₂ 32 = 5 halvings.');
    expect(step()).toHaveTextContent('Checking one test at a time could take up to 32 runs.');

    // The answer holds for 4.5 s. The clock also moves with real time (shouldAdvanceTime), which on a
    // slow runner adds a few milliseconds, so the checks stay clear of the exact boundary.
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(step()).toHaveTextContent('Found it');
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(step()).toHaveTextContent('Run 1 of 8');
  });

  it('waits for the visitor when they ask for less motion, and announces each step', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    reducedMotion(true);
    await show();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(step()).toHaveTextContent('Run 1 of 8');
    expect(step()).toHaveAttribute('aria-live', 'polite');
    expect(button('Play')).toBeInTheDocument();
    expect(button('Back')).toBeDisabled();
  });

  it('plays when there is no motion preference to read', async () => {
    reducedMotion(false);
    await show();
    expect(button('Pause')).toBeInTheDocument();
  });

  it('steps forward and back, stops at either end, and starts over', async () => {
    reducedMotion(true);
    await show();
    fireEvent.click(button('Next'));
    expect(step()).toHaveTextContent('Run 2 of 8');
    expect(screen.getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step')).toHaveTextContent('tests 17–32 → victim failed');
    fireEvent.click(button('Back'));
    expect(step()).toHaveTextContent('Run 1 of 8');
    for (let i = 0; i < 10; i += 1) if (!button('Next').hasAttribute('disabled')) fireEvent.click(button('Next'));
    expect(step()).toHaveTextContent('Found it: test 23, in 8 runs');
    expect(button('Next')).toBeDisabled();
    fireEvent.click(button('Start over'));
    expect(step()).toHaveTextContent('Run 1 of 8');
  });

  it('pausing stops it, and stepping by hand pauses it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    fireEvent.click(button('Pause'));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(step()).toHaveTextContent('Run 1 of 8');
    fireEvent.click(button('Play'));
    await act(() => vi.advanceTimersByTimeAsync(1800));
    expect(step()).toHaveTextContent('Run 2 of 8');
    fireEvent.click(button('Next'));
    expect(button('Play')).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(step()).toHaveTextContent('Run 3 of 8');
  });

  it('lists every run, and says when one suspect is left', async () => {
    reducedMotion(true);
    // Test 24 of 32: the last halving weighs test 23 alone, and it passes.
    await show({ polluter: 24 });
    expect(screen.getAllByRole('listitem').slice(0, 9).map((li) => li.textContent)).toEqual([
      'tests 1–16 → victim passed',
      'tests 17–32 → victim failed',
      'tests 17–24 → victim failed',
      'tests 17–20 → victim passed',
      'tests 21–24 → victim failed',
      'tests 21–22 → victim passed',
      'tests 23–24 → victim failed',
      'test 23 → victim passed',
      'test 24 → victim failed',
    ]);
    for (let i = 0; i < 7; i += 1) fireEvent.click(button('Next'));
    expect(step()).toHaveTextContent("Run 8 of 9: test 23, then the victimThe victim passed, so the polluter isn't among them: one suspect is left.");
  });

  it('shows its own code coverage from the latest daily run, rounding down', async () => {
    reducedMotion(true);
    const measure = (covered: number, total: number) => ({ pct: (covered / total) * 100, covered, total });
    await show({ coverage: { statements: measure(341, 341), branches: measure(127, 128), functions: measure(80, 80), lines: measure(293, 293) } });
    const figures = screen.getByLabelText('Code coverage of the Heavy Pill method, in the latest daily run');
    expect([...figures.querySelectorAll('div')].map((d) => d.textContent)).toEqual([
      'Statements100% 341 of 341',
      'Branches99% 127 of 128',
      'Functions100% 80 of 80',
      'Lines100% 293 of 293',
    ]);
  });

  it('leaves the figures out for a report from before they were measured', async () => {
    reducedMotion(true);
    await show({ coverage: null });
    expect(screen.getByText(/measured on their own/)).toBeInTheDocument();
    expect(screen.queryByRole('definition')).toBeNull();
  });
});
