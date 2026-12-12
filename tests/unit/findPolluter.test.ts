import { describe, expect, it } from 'vitest';
import { describeTests, weighings } from '../../frontend/src/content/polluterSearch';
import { findPolluters, minimize, split } from '../../scripts/find-polluter/minimize.mjs';

const tests = (n: number) => Array.from({ length: n }, (_, i) => `test ${i + 1}`);

/** A fake suite: the victim fails when every test in `polluters` ran before it. */
function suite(polluters: string[]) {
  let runs = 0;
  const fails = async (subset: string[]) => {
    runs += 1;
    return polluters.every((p) => subset.includes(p));
  };
  return { fails, runs: () => runs };
}

describe('polluter search (the Heavy Pill puzzle, applied to tests)', () => {
  it('splits candidates into ordered, nearly equal groups', () => {
    expect(split(tests(5), 2)).toEqual([['test 1', 'test 2', 'test 3'], ['test 4', 'test 5']]);
    expect(split(tests(3), 4)).toEqual([['test 1'], ['test 2'], ['test 3']]);
  });

  it('finds one polluter among 1,000 tests in about log2(1000) = 10 weighings', async () => {
    const { fails, runs } = suite(['test 637']);
    expect(await minimize(tests(1000), fails)).toEqual(['test 637']);
    expect(runs()).toBeLessThanOrEqual(20);
  });

  it('finds every polluter position, first and last included', async () => {
    for (const position of [1, 2, 50, 99, 100]) {
      const { fails } = suite([`test ${position}`]);
      expect(await minimize(tests(100), fails)).toEqual([`test ${position}`]);
    }
  });

  it('finds two tests that only pollute together, in their original order', async () => {
    const { fails } = suite(['test 80', 'test 3']);
    expect(await minimize(tests(100), fails)).toEqual(['test 3', 'test 80']);
  });

  it('reports a victim that fails on its own instead of blaming other tests', { tags: ['negative'] }, async () => {
    const result = await findPolluters(tests(10), async () => true);
    expect(result.verdict).toBe('fails-alone');
  });

  it('reports when no candidate pollutes the victim', { tags: ['negative'] }, async () => {
    const result = await findPolluters(tests(10), async () => false);
    expect(result.verdict).toBe('not-reproduced');
    expect(result.runs).toBe(2);
  });

  it('the Metrics page shows exactly the weighings the tool makes', async () => {
    for (const polluter of [1, 7, 16, 17, 23, 32]) {
      const groups: number[][] = [];
      const candidates = Array.from({ length: 32 }, (_, i) => i + 1);
      const found = await minimize(candidates, async (subset) => subset.includes(polluter), (group) => groups.push(group));
      const shown = weighings(32, polluter);
      expect(shown.map((w) => w.group)).toEqual(groups);
      expect(found).toEqual([polluter]);
      const last = shown[shown.length - 1]!;
      // The last run always singles out the polluter: it's the one test weighed, and the victim failed.
      expect(last).toMatchObject({ group: [polluter], failed: true });
    }
  });

  it('describes groups of tests in words', () => {
    expect(describeTests([1, 2, 3, 4])).toBe('tests 1–4');
    expect(describeTests([23])).toBe('test 23');
    expect(describeTests([3, 9])).toBe('tests 3, 9');
  });

  it('counts every run, including the two checks before the search', async () => {
    const { fails } = suite(['test 5']);
    const result = await findPolluters(tests(8), fails);
    expect(result).toMatchObject({ verdict: 'found', polluters: ['test 5'] });
    expect(result.runs).toBeLessThanOrEqual(2 + 2 * 3);
  });
});
