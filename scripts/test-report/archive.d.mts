import type { Metrics } from '../../frontend/src/api/metrics';

/** A line of the report's history.json. */
export interface HistoryLine {
  date: string;
  status: 'healthy' | 'attention' | 'incomplete';
  checks?: number | null;
  checksPassed?: number | null;
  failed?: number | null;
  coverage?: number | null;
  median?: number | null;
  run?: string | null;
}
export interface IndexEntry {
  date: string;
  status: HistoryLine['status'];
  checks: number | null;
  checksPassed: number | null;
  failed: number | null;
  flaky: number | null;
  skipped: number | null;
  devices: number | null;
  coverage: number | null;
  median: number | null;
  run: string | null;
  detail: boolean;
}
export interface RunIndex {
  version: 1;
  runs: IndexEntry[];
}
export function compact(metrics: Metrics): Metrics;
export function entry(line: HistoryLine, metrics?: Metrics): IndexEntry;
export function mergeIndex(index: RunIndex | null, history: HistoryLine[], date: string, metrics: Metrics): RunIndex;
export interface Files {
  read(path: string): string;
  exists(path: string): boolean;
  write(path: string, text: string): void;
}
export const nodeFiles: Files;
export function archive(site: string, out: string, files?: Files): string;
