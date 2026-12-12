export function split<T>(items: T[], n: number): T[][];
export function minimize<T>(candidates: T[], fails: (subset: T[]) => Promise<boolean>, onWeigh?: (group: T[], of: number) => void): Promise<T[]>;
export function findPolluters<T>(
  candidates: T[],
  fails: (subset: T[]) => Promise<boolean>,
  onWeigh?: (group: T[], of: number) => void,
): Promise<{ verdict: 'fails-alone' | 'not-reproduced'; runs: number } | { verdict: 'found'; polluters: T[]; runs: number }>;
