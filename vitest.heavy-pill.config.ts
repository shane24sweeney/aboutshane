import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// `npm run test:coverage:heavy-pill`: code coverage of the Heavy Pill method on its own, the polluter
// finder (scripts/find-polluter) and the site's step-by-step view of it, held at 100%. The same tests
// as `npm test`; only what is measured, and the bar, differ.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    coverage: {
      ...base.test?.coverage,
      include: [
        'scripts/find-polluter/**/*.mjs',
        'frontend/src/content/polluterSearch.ts',
        'frontend/src/components/PolluterSearch.tsx',
        'frontend/src/components/PolluterSearch3D.tsx',
      ],
      exclude: [],
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage-heavy-pill',
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
