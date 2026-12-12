// Finds the tests that make another test fail when they run before it ("polluters": they leave
// behind shared state such as a module cache, a mock, storage or a Spring bean).
//
// The idea is the Heavy Pill puzzle (Find the Defective Box): with one scale you can't weigh every
// bottle, so you weigh a chosen mix of them at once and read the answer from that one result. Here
// the scale is one run of a group of candidate tests followed by the victim test: if the victim
// fails, a polluter is in the group. Weighing half of the candidates at a time finds a single
// polluter among N tests in log2(N) halvings of one or two runs each (1,000 tests: 10 halvings, 20
// runs at most) instead of up to N. The second run of a halving checks the other half when the first
// passes, rather than assuming the polluter is there, which is what lets it catch polluting pairs.
//
// Some failures need two tests together (one sets a flag, another trips over it), so neither half
// fails on its own. Then this narrows the search the way delta debugging (ddmin, Zeller 2002) does:
// it tries smaller pieces and the complements of pieces, and returns a set where removing any one
// test makes the victim pass again.

/** Splits `items` into `n` nearly equal, ordered chunks. */
export function split(items, n) {
  const chunks = [];
  let start = 0;
  for (let i = 0; i < n; i += 1) {
    const end = start + Math.ceil((items.length - start) / (n - i));
    if (end > start) chunks.push(items.slice(start, end));
    start = end;
  }
  return chunks;
}

/**
 * The smallest set of `candidates` (kept in their original order) that still makes the victim
 * fail. `fails(subset)` runs the subset and then the victim, and resolves to true if the victim
 * failed. Assumes `fails(candidates)` is true; check that first (see findPolluters).
 * `onWeigh` is told about each run, for progress output.
 */
export async function minimize(candidates, fails, onWeigh = () => {}) {
  let current = candidates;
  let n = 2;
  while (current.length >= 2) {
    const chunks = split(current, n);
    let narrowed = false;
    // A piece on its own: the usual single-polluter case, halving each time.
    for (const chunk of chunks) {
      onWeigh(chunk, current.length);
      if (await fails(chunk)) {
        current = chunk;
        n = 2;
        narrowed = true;
        break;
      }
    }
    // Everything but a piece: polluters that only fail together, spread across pieces.
    if (!narrowed && n > 2) {
      for (const chunk of chunks) {
        const rest = current.filter((test) => !chunk.includes(test));
        onWeigh(rest, current.length);
        if (await fails(rest)) {
          current = rest;
          n = Math.max(n - 1, 2);
          narrowed = true;
          break;
        }
      }
    }
    if (!narrowed) {
      if (n >= current.length) break;
      n = Math.min(current.length, n * 2);
    }
  }
  return current;
}

/**
 * The whole search. Returns:
 * - { verdict: 'fails-alone' }: the victim fails with nothing before it, so it isn't polluted.
 * - { verdict: 'not-reproduced' }: it passes even after every candidate, so nothing here pollutes it.
 * - { verdict: 'found', polluters, runs }: the smallest set of tests that makes it fail.
 */
export async function findPolluters(candidates, fails, onWeigh = () => {}) {
  let runs = 0;
  const measure = async (subset) => {
    runs += 1;
    return fails(subset);
  };
  onWeigh([], candidates.length);
  if (await measure([])) return { verdict: 'fails-alone', runs };
  onWeigh(candidates, candidates.length);
  if (!(await measure(candidates))) return { verdict: 'not-reproduced', runs };
  const polluters = await minimize(candidates, measure, onWeigh);
  return { verdict: 'found', polluters, runs };
}
