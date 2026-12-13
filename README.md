# Test history

Every daily test run's results, kept for good. The daily workflow
(`.github/workflows/production-smoke.yml`, "Keep the day's results") adds one day at a time with
`scripts/test-report/archive.mjs`, and publishes `runs/` with the report on GitHub Pages. The
site's Test history tab (https://selenium-automation.com/test-history) reads it from there.

- `runs/index.json`: one line per day, newest first: result, checks, flaky, skipped, devices,
  coverage and the GitHub Actions run, where that day's full reports can be downloaded for 90 days.
- `runs/<date>.json`: that day's figures, in the same shape as the report's `metrics.json`.
  `<date>` is the UTC date the report was built.

Days from 2026-11-29 to 2026-12-13 were rebuilt from their runs' stored artifacts. Earlier days
kept only the headline numbers in the report's history.json.
