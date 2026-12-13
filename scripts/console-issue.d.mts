export interface PageErrors {
  path: string;
  device: string;
  errors: string[];
}
export function readErrors(errorsDir: string): PageErrors[];
export function issueBody(found: PageErrors[], date: string, runUrl: string): string;
