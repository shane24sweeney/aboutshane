/**
 * The weighings the polluter search makes (scripts/find-polluter, `npm run find-polluter`) when one
 * test pollutes another, for the Metrics page's 3D view. Like the Heavy Pill puzzle, each weighing
 * is one run: a group of candidate tests, then the victim. If the victim fails, the polluter is in
 * the group; if not, it's in the rest. These are the same steps scripts/find-polluter/minimize.mjs
 * takes for a single polluter (tests/unit/findPolluter.test.ts checks they match).
 */
export interface Weighing {
  /** Tests run before the victim this time (numbered from 1). */
  group: number[];
  /** Tests still suspected before this weighing. */
  suspects: number[];
  /** Whether the victim failed, i.e. the polluter is in the group. */
  failed: boolean;
}

/** Splits `items` into two ordered halves, the first one larger when the count is odd. */
const halves = (items: number[]) => {
  const middle = Math.ceil(items.length / 2);
  return [items.slice(0, middle), items.slice(middle)] as const;
};

/** Every weighing, in order, that finds `polluter` among tests 1 to `total`. */
export function weighings(total: number, polluter: number): Weighing[] {
  const steps: Weighing[] = [];
  let suspects = Array.from({ length: total }, (_, i) => i + 1);
  while (suspects.length >= 2) {
    for (const group of halves(suspects)) {
      const failed = group.includes(polluter);
      steps.push({ group, suspects, failed });
      if (failed) {
        suspects = group;
        break;
      }
    }
  }
  return steps;
}

/** "tests 1–16", "test 23", or "tests 3, 9" for a short list. */
export function describeTests(tests: number[]): string {
  if (tests.length === 1) return `test ${tests[0]}`;
  const consecutive = tests.every((t, i) => i === 0 || t === tests[i - 1]! + 1);
  return consecutive ? `tests ${tests[0]}–${tests[tests.length - 1]}` : `tests ${tests.join(', ')}`;
}
