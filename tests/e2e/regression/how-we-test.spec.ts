import { expect, test } from '../support/fixtures';
import reels from '../support/reels.sample.json' with { type: 'json' };
import { and, given, then, when } from '../support/steps';

// How we test: the strategy page. The daily report and the recordings come from the samples in
// ../support (metrics.sample.json, reels.sample.json), served by ../support/fixtures.ts.

test.describe('how we test page', () => {
  test('opens with the two quotes and their portraits', async ({ page }) => {
    await when('the visitor opens How we test', () => page.goto('/how-we-test'));
    const quotes = page.getByRole('group', { name: 'Two quotes' });
    await then('Einstein’s and Michelangelo’s quotes stand at the top, each with its portrait', async () => {
      await expect(quotes.getByText('Life is like riding a bicycle. To keep your balance, you must keep moving.')).toBeVisible();
      await expect(quotes.getByText('Ancora imparo.', { exact: false })).toBeVisible();
      for (const name of ['Albert Einstein in 1921', 'Michelangelo, in a portrait of about 1545']) {
        const portrait = quotes.getByRole('img', { name });
        await expect(portrait).toBeVisible();
        await expect.poll(() => portrait.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      }
    });
    await and('the quotes come before the first section', async () => {
      const quotesTop = (await quotes.boundingBox())!.y;
      const firstSection = (await page.getByRole('heading', { level: 2, name: /Relativity/ }).boundingBox())!.y;
      expect(quotesTop).toBeLessThan(firstSection);
    });
  });

  test('reads today’s report as rules × frames, and links each time-bending test to its code', async ({ page }) => {
    await when('the visitor opens How we test', () => page.goto('/how-we-test'));
    await then('today’s grid lists every rule area and frame', async () => {
      const grid = page.getByRole('region', { name: 'Rules by frame, today' });
      await expect(grid.getByRole('rowheader', { name: 'Accessibility' })).toBeVisible();
      await expect(grid.getByRole('columnheader', { name: 'Desktop', exact: true })).toBeVisible();
    });
    await and('each time-bending test links to its source on GitHub', async () => {
      const links = page.getByRole('region', { name: /Time dilation/ }).getByRole('link', { name: 'See the test' });
      expect(await links.count()).toBeGreaterThanOrEqual(4);
      for (const href of await links.evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href))) {
        expect(href).toMatch(/^https:\/\/github\.com\/shane24sweeney\/aboutshane\/blob\/master\//);
      }
    });
    await and('Brownian motion gives today’s flaky rate with its range', () =>
      expect(page.getByRole('region', { name: /Brownian motion/ })).toContainText('95% Wilson interval'),
    );
  });

test('draws today’s test pyramid and the TMMi self-assessment', async ({ page }) => {
  await when('the visitor opens How we test', () => page.goto('/how-we-test'));
  await then('the pyramid has four layers, the base the widest', async () => {
    const layers = page.getByRole('list', { name: /from the top of the pyramid to its base/ }).locator('.how-layer-bar');
    await expect(layers).toHaveCount(4);
    const widths = await layers.evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().width));
    expect(widths[3]).toBe(Math.max(...widths));
  });
  await and('the TMMi table rates all 16 process areas and says it is a self-assessment', async () => {
    const table = page.getByRole('region', { name: 'TMMi self-assessment' });
    await expect(table.locator('tbody tr')).toHaveCount(16);
    await expect(page.getByRole('region', { name: /TMMi self-assessment/ }).first()).toContainText('self-assessment');
  });
  await and('on every screen the table fits, and each area name is wide enough to read', async () => {
    // On phones the four columns once squeezed the area names to one letter wide.
    const region = page.getByRole('region', { name: 'TMMi self-assessment', exact: true });
    await region.scrollIntoViewIfNeeded();
    const fit = await region.evaluate((el) => ({
      overflow: el.scrollWidth - el.clientWidth,
      narrowest: Math.min(...Array.from(el.querySelectorAll('th[scope="row"]'), (th) => th.getBoundingClientRect().width)),
    }));
    expect(fit.overflow).toBeLessThanOrEqual(1);
    expect(fit.narrowest).toBeGreaterThan(100);
  });
});

  test('shows every recording as a poster, and downloads a video only when played', async ({ page }) => {
    const videos: string[] = [];
    await given('the visitor is watching which videos the page asks for', () => {
      page.on('request', (r) => /\.(webm|mp4)$/.test(new URL(r.url()).pathname) && videos.push(r.url()));
    });
    await when('they open How we test', () => page.goto('/how-we-test'));
    const section = page.getByRole('region', { name: /Watch it run/ });
    await then('there is one recording for each kind of testing, and no video has been fetched', async () => {
      for (const { title } of reels.reels) await expect(section.getByRole('heading', { level: 3, name: title })).toBeVisible();
      await expect(section.getByRole('button', { name: /^▶ Play: / })).toHaveCount(reels.reels.length);
      await expect(section.locator('video')).toHaveCount(0);
      expect(videos).toEqual([]);
    });
    await when('they play the iPhone recording', () => section.getByRole('button', { name: '▶ Play: On an iPhone' }).click());
    await then('only that video loads', async () => {
      await expect(section.locator('video')).toHaveCount(1);
      await expect(section.locator('video')).toHaveAttribute('src', /\/showcase\/iphone\.webm$/);
    });
  });

  test('each frame’s “Watch it” link jumps to its recording, also when opened directly', async ({ page }) => {
    await given('the visitor opens How we test', () => page.goto('/how-we-test'));
    const iphone = page.getByRole('heading', { level: 3, name: 'On an iPhone' });
    await then('every “Watch …” link, in the frames and the pyramid, points at a recording on the page', async () => {
      await expect(iphone).toBeAttached();
      const watch = page.getByRole('link', { name: /^Watch / });
      await expect(page.getByRole('list', { name: /from the top of the pyramid/ }).getByRole('link', { name: /^Watch / })).toHaveCount(5);
      for (const href of await watch.evaluateAll((links) => links.map((a) => a.getAttribute('href')!))) {
        await expect(page.locator(href)).toHaveCount(1);
      }
    });
    await when('they open a link to the iPhone recording in a new visit', async () => {
      await page.goto('/how-we-test#reel-iphone');
    });
    await then('the page scrolls to it once the recordings load', () => expect(iphone).toBeInViewport());
  });

  test('has no “Watch …” links before any recording is published', { tag: '@negative' }, async ({ page }) => {
    await given('there are no recordings yet', () => page.route('**/showcase/reels.json', (route) => route.fulfill({ status: 404 })));
    await when('the visitor opens How we test', () => page.goto('/how-we-test'));
    await then('it says the recordings are coming, and links to none', async () => {
      await expect(page.getByTestId('reels-empty')).toHaveText('The recordings appear after the next daily test run.');
      await expect(page.getByRole('link', { name: /^Watch / })).toHaveCount(0);
    });
  });

  test('is linked from the quality dashboard, and links back', async ({ page }) => {
    await given('the visitor is on the quality dashboard', () => page.goto('/metrics'));
    await when('they follow "See how we test"', () => page.getByRole('link', { name: /See how we test/ }).click());
    await then('How we test opens', () => expect(page.getByRole('heading', { level: 1, name: 'How we test' })).toBeVisible());
    await and('its Heavy Pill link goes back to that section of the dashboard', async () => {
      await page.getByRole('link', { name: 'Heavy Pill method on the dashboard' }).click();
      await expect(page).toHaveURL(/\/metrics#heavy-pill$/);
    });
  });
});
