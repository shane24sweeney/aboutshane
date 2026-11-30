import { expect, test } from '../support/fixtures';
import { pages } from '../support/pages';
import { and, given, then, when } from '../support/steps';

// scripts/prerender.mjs writes each page's text into its HTML for tools that don't run JavaScript:
// resume parsers, recruiter tools and plain crawlers.

test.describe('pre-rendered pages', () => {
  for (const { path, heading } of pages) {
    test(`${path} has its own HTML with the page's text`, async ({ request }) => {
      await given('a client that reads HTML without running JavaScript', () => {});
      const response = await when(`it requests ${path}`, () => request.get(path));
      const html = await response.text();

      await then("the HTML holds the page's heading", () => {
        expect(response.status()).toBe(200);
        expect(html).toContain(`<h1>${heading.replaceAll('&', '&amp;')}</h1>`);
      });
      await and('points search engines and link previews at the page itself', () => {
        expect(html).toContain(`<link rel="canonical" href="https://selenium-automation.com${path}" />`);
        expect(html).toContain(`<meta property="og:url" content="https://selenium-automation.com${path}" />`);
      });
    });
  }

  test('the bare domain serves the home page, with links to every page and structured data', async ({ request }) => {
    await given('a site checker or crawler that reads HTML without running JavaScript', () => {});
    const html = await when('it requests the bare domain', async () => (await request.get('/')).text());
    await then('it gets the home page: its heading and summary', () => {
      expect(html).toContain('<h1>Shane James Sweeney</h1>');
      expect(html).toContain('<h2>Professional Summary</h2>');
    });
    await and('a link to every page and to LinkedIn and GitHub', () => {
      for (const { path } of pages) expect(html).toContain(`<a href="${path}">`);
      expect(html).toContain('<a href="https://linkedin.com/in/shane-sweeney-37a934135">LinkedIn</a>');
      expect(html).toContain('<a href="https://github.com/shane24sweeney">GitHub</a>');
    });
    await and('structured data saying who Shane is', () => {
      const json = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1];
      const person = JSON.parse(json ?? '{}')['@graph']?.[0];
      expect(person).toMatchObject({ '@type': 'Person', name: 'Shane James Sweeney', address: { addressLocality: 'Kennesaw', addressRegion: 'GA' } });
      expect(person.jobTitle).toContain('Test Automation Architect');
      expect(person.sameAs).toContain('https://github.com/shane24sweeney');
    });
  });

  test('sitemap.xml lists every page, and robots.txt points to it', async ({ request }) => {
    const sitemap = await when('a crawler reads the sitemap', async () => (await request.get('/sitemap.xml')).text());
    await then('it lists each page by its full address', () => {
      for (const { path } of pages) expect(sitemap).toContain(`<loc>https://selenium-automation.com${path}</loc>`);
    });
    await and('robots.txt names it', async () => expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap: https://selenium-automation.com/sitemap.xml'));
  });

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('the resume shows every role and its bullets', async ({ page }) => {
      await given('a browser with JavaScript turned off', () => {});
      await when('it opens the resume', () => page.goto('/resume'));
      await then('the full resume is readable', async () => {
        await expect(page.getByRole('heading', { level: 1, name: 'Professional Experience' })).toBeVisible();
        await expect(page.getByRole('heading', { name: /Fifth Third Bank/ })).toBeVisible();
        await expect(page.getByText(/increasing automated test coverage from 45% to 80%/)).toBeVisible();
        await expect(page.getByRole('heading', { name: /GE$/ })).toBeVisible();
      });
    });

    test('the home page shows the summary and strengths', async ({ page }) => {
      await given('a browser with JavaScript turned off', () => {});
      await when('it opens the home page', () => page.goto('/home'));
      await then('the profile is readable', async () => {
        await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
        await expect(page.getByText(/15\+ years in test automation/).first()).toBeVisible();
        // A regular expression: plain-string getByText doesn't match text that came from <noscript>.
        await expect(page.getByText(/^Mobile Automation \(Appium iOS\/Android\)$/)).toBeVisible();
      });
    });
  });

  test('with JavaScript, visitors see the normal page and not the pre-rendered text', async ({ page }) => {
    await given('a normal browser', () => {});
    await when('it opens the resume', () => page.goto('/resume'));
    await then('the interactive resume is shown', () =>
      expect(page.getByRole('button', { name: /Fifth Third Bank/i })).toBeVisible(),
    );
    await and('the pre-rendered copy stays hidden', () =>
      expect(page.getByText(/^Turn on JavaScript for the full site\.$/)).toBeHidden(),
    );
  });
});
