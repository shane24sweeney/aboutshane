import { defineConfig, devices, type Project } from '@playwright/test';
import { PHONE_MAX_WIDTH } from './tests/e2e/support/viewports';

const isCI = Boolean(process.env.CI);
const localURL = 'http://localhost:4173';
const productionURL = process.env.PRODUCTION_URL ?? 'https://selenium-automation.com';
/**
 * Regression: the full suite, against the local production build with mocked APIs. Runs on every
 * push and pull request. Smoke: quick read-only checks of the live site. Runs daily and after deploys.
 */
export const regressionDir = './tests/e2e/regression';
const smokeDir = './tests/e2e/smoke';
/** Phone-only checks; they skip themselves on wider screens, so desktops and tablets leave them out. */
const phoneLayoutSpec = /mobile\.spec\.ts/;
/** Measured with Chromium's layout-shift API and CDP throttling, so other engines leave it out. */
const chromiumOnlySpec = /layout-stability\.spec\.ts/;

type DeviceName = keyof typeof devices;

/**
 * A regression project for one device, given only the tests that can run on it, so the report has
 * no skipped tests that could never have run: no phone-layout checks wider than a phone, no
 * Chromium-only measurements in Firefox or WebKit, and no hover tests (@hover) on touch screens.
 * The tests still skip themselves on such devices, for anyone who runs them there by hand.
 */
function regression(name: string, device: DeviceName, use: Project['use'] = {}): Project {
  const profile = devices[device];
  const testIgnore = [
    ...(profile.viewport.width > PHONE_MAX_WIDTH ? [phoneLayoutSpec] : []),
    ...(profile.defaultBrowserType !== 'chromium' ? [chromiumOnlySpec] : []),
  ];
  return {
    name,
    testDir: regressionDir,
    testIgnore,
    ...(profile.isMobile ? { grepInvert: /@hover/ } : {}),
    use: { ...profile, ...use, baseURL: localURL },
  };
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  // In CI, failures show in the job log (list), as annotations (github), in the job summary
  // (github-summary), and in junit.xml, results.json and the HTML report, which the workflows upload.
  reporter: isCI
    ? [
        ['html', { open: 'never' }],
        ['github'],
        ['list'],
        ['junit', { outputFile: 'test-results/junit.xml' }],
        // Read by scripts/test-report/build.mjs for the daily report and email.
        ['json', { outputFile: 'test-results/results.json' }],
        ['./tests/e2e/support/reporters/github-summary.ts'],
        // CI shards (PW_SHARD=1..n) also write a blob, merged into one report by the job that waits for them.
        ...(process.env.PW_SHARD ? ([['blob', { fileName: `report-${process.env.PW_SHARD}.zip` }]] as const) : []),
      ]
    : [['html', { open: 'never' }], ['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // Regression: local production build; the contact API is mocked so these never send email.
    regression('desktop', 'Desktop Chrome'),
    // Emulated phones: Android on Chromium, iPhone on WebKit, from the smallest to the largest
    // current screens.
    ...(
      [
        ['mobile', 'Pixel 7'],
        ['mobile-small', 'Galaxy S24'],
        ['mobile-safari', 'iPhone 15'],
        ['mobile-safari-small', 'iPhone SE (3rd gen)'],
        ['mobile-safari-large', 'iPhone 15 Pro Max'],
      ] as const
    ).map(([name, device]) => regression(name, device)),
    // Cross-browser: the same regression suite in the other major desktop browsers, on tablets
    // (where the top bar changes layout) and on the newest phones. Run with `npm run test:browsers`
    // and in CI's Cross-browser job; Edge and branded Chrome use the installed browsers.
    ...(
      [
        ['firefox', 'Desktop Firefox', undefined],
        ['safari', 'Desktop Safari', undefined],
        ['edge', 'Desktop Edge', 'msedge'],
        ['chrome', 'Desktop Chrome', 'chrome'],
      ] as const
    ).map(([name, device, channel]) =>
      regression(name, device, {
        ...(channel ? { channel } : {}),
        // Headless Firefox on Linux has no WebGL, which used to skip its 3D tests on the CI runners.
        // There CI runs it with a window on a virtual display (xvfb-run, HEADED_FIREFOX=1), where it
        // draws with Mesa's software renderer, and these prefs stop it refusing that renderer.
        // NO_WEBGL=1 turns WebGL off instead, to check the "can't draw 3D" fallback.
        ...(name === 'firefox'
          ? {
              ...(process.env.HEADED_FIREFOX ? { headless: false } : {}),
              launchOptions: {
                firefoxUserPrefs: process.env.NO_WEBGL
                  ? { 'webgl.disabled': true }
                  : { 'webgl.force-enabled': true, 'webgl.disable-fail-if-major-performance-caveat': true },
              },
            }
          : {}),
      }),
    ),
    // Picked up by the "tablet-*" and "phone-*" patterns in `npm run test:browsers`. iOS devices run
    // in WebKit and Android ones in Chromium, as Playwright's device profiles say.
    ...(
      [
        // iOS
        ['tablet-ipad', 'iPad (gen 11)'],
        ['tablet-ipad-mini', 'iPad Mini'],
        ['tablet-ipad-pro-11', 'iPad Pro 11'],
        ['phone-iphone-16e', 'iPhone 16e'],
        ['phone-iphone-air', 'iPhone Air'],
        ['phone-iphone-17-pro', 'iPhone 17 Pro'],
        ['phone-iphone-17-pro-max', 'iPhone 17 Pro Max'],
        // Android
        ['tablet-android', 'Galaxy Tab S9'],
        ['phone-pixel-9', 'Pixel 9'],
        ['phone-pixel-10-pro-xl', 'Pixel 10 Pro XL'],
        ['phone-galaxy-a55', 'Galaxy A55'],
        ['phone-galaxy-z-flip-7', 'Galaxy Z Flip 7'],
        // Unfolded it is wider than a phone, so it gets the tablet layout and no phone-layout checks.
        ['phone-galaxy-z-fold-7', 'Galaxy Z Fold 7'],
      ] as const
    ).map(([name, device]) => regression(name, device)),
    // Short recordings of checks, slowed down to be watchable, for the How we test and Metrics pages. Run by
    // the daily workflow (`npm run test:showcase`); tests/e2e/showcase/recorder.ts explains. Each reel
    // runs in its own engine: *.webkit.spec.ts in WebKit, *.firefox.spec.ts in Firefox, the rest in Chromium.
    {
      name: 'showcase',
      testDir: './tests/e2e/showcase',
      testIgnore: /\.(webkit|firefox|report)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: localURL, launchOptions: { slowMo: 300 } },
    },
    {
      name: 'showcase-webkit',
      testDir: './tests/e2e/showcase',
      testMatch: /\.webkit\.spec\.ts$/,
      use: { ...devices['Desktop Safari'], baseURL: localURL, launchOptions: { slowMo: 300 } },
    },
    {
      name: 'showcase-firefox',
      testDir: './tests/e2e/showcase',
      testMatch: /\.firefox\.spec\.ts$/,
      use: {
        ...devices['Desktop Firefox'],
        baseURL: localURL,
        // WebGL for the 3D charts: on the Linux runners Firefox needs a window on a virtual display
        // (xvfb-run, HEADED_FIREFOX=1) and these prefs to use the software renderer.
        ...(process.env.HEADED_FIREFOX ? { headless: false } : {}),
        launchOptions: { slowMo: 300, firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disable-fail-if-major-performance-caveat': true } },
      },
    },
    // The reels that film the daily report's own pages (JaCoCo, JMeter): recorded by the report job once
    // it has built the report, served from REPORT_SITE (`npm run test:showcase:report`).
    {
      name: 'showcase-report',
      testDir: './tests/e2e/showcase',
      testMatch: /\.report\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], launchOptions: { slowMo: 300 } },
    },
    // Smoke: read-only checks against the live site and API.
    {
      name: 'production',
      testDir: smokeDir,
      use: { ...devices['Desktop Chrome'], baseURL: productionURL },
    },
    // The live site on phones: the page checks from the smoke suite plus the phone-layout checks.
    // API-only smoke tests stay desktop-only so the API's 2 req/s throttle isn't spent three times;
    // the phone-layout checks serve content from content/*.json (see support/fixtures.ts) for the same reason.
    ...(
      [
        ['production-mobile', 'Pixel 7'],
        ['production-mobile-safari', 'iPhone 15'],
      ] as const
    ).map(([name, device]) => ({
      name,
      testMatch: [/smoke\/.*\.spec\.ts/, /regression\/mobile\.spec\.ts/],
      grep: /is up|renders content from the live API|phone layout|logs no errors to the console/,
      use: { ...devices[device], baseURL: productionURL },
    })),
  ],
  webServer: process.env.SKIP_WEBSERVER
    ? undefined
    : {
        // Serves the existing frontend/build output; run `npm run build` first.
        command: 'npm run preview',
        url: localURL,
        reuseExistingServer: !isCI,
        timeout: 60_000,
      },
});
