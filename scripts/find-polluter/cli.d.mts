export interface RunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}
export interface Io {
  root: string;
  scratch: string;
  run(command: string, args: string[], options?: { cwd?: string; env?: Record<string, string> }): RunResult;
  read(path: string): string;
  write(path: string, text: string): void;
  list(dir: string): string[];
  log(line: string): void;
  error(line: string): void;
}
export const USAGE: string;
export function nodeIo(): Io;
export function main(args: string[], io?: Io): Promise<number>;
