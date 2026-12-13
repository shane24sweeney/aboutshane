import { describe, expect, it } from 'vitest';
import { issueBody, readErrors } from '../../scripts/console-issue.mjs';

describe('the live site console-errors issue', () => {
  it('lists each page and device once, in order, and reads only the .json files', () => {
    expect(readErrors('tests/unit/fixtures/console-errors').map((e) => `${e.path} ${e.device}`)).toEqual(['/home production-mobile', '/resume production']);
  });

  it('finds nothing when the check wrote nothing', { tags: ['negative'] }, () => {
    expect(readErrors('tests/unit/fixtures/no-such-dir')).toEqual([]);
  });

  it('quotes each error as code, so an error message can never break the table or render as markup', { tags: ['negative', 'security'] }, () => {
    const body = issueBody([{ path: '/home', device: 'production', errors: ['<img src=x onerror=alert(1)> `tick` | pipe\nline'] }], '2026-12-12', 'https://run');
    expect(body).toContain('| /home | production | `<img src=x onerror=alert(1)> ˋtickˋ \\| pipe line` |');
    expect(body).toContain('[The run](https://run)');
    expect(body).toContain('closes by itself');
  });

  it('keeps very long errors short', () => {
    const body = issueBody([{ path: '/home', device: 'production', errors: ['x'.repeat(1000)] }], '2026-12-12', 'https://run');
    expect(body).not.toContain('x'.repeat(301));
  });
});
