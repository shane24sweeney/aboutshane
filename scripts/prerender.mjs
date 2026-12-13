// Runs after `vite build`. Writes frontend/build/<page>/index.html for every route, so a request
// for /resume gets a page of its own instead of the shared index.html:
//
// - its <noscript> holds the page's full text, built from content/*.json, for anything that reads
//   the HTML without running JavaScript (resume parsers, recruiter tools, plain crawlers). Browsers
//   with JavaScript ignore <noscript>, so visitors see the app exactly as before.
// - its canonical link and og:url point at the page itself.
// - its <noscript> also has the site menu and footer as real links, so a crawler can find every
//   page, and its <head> describes Shane as structured data (schema.org Person, JSON-LD).
// The site's root (/) gets the home page's HTML, and sitemap.xml lists every page.
//
// CloudFront (SpaRoutingFunction in infra/template.yaml) and the local preview server
// (frontend/vite.config.ts) map /<page> to /<page>/index.html. Run on its own with
// `node scripts/prerender.mjs` after a build.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const build = new URL('frontend/build/', root);
const SITE = 'https://selenium-automation.com';

/** The routes the app serves; keep in step with App.tsx and the routing rules above. */
export const PAGES = ['home', 'about', 'contact', 'resume', 'testimonials', 'education', 'charity', 'running', 'metrics', 'how-we-test', 'test-history', 'analytics'];

/** Each page's name in the menu, in the app's order. */
const LABELS = {
  home: 'Home',
  resume: 'Résumé',
  education: 'Education',
  testimonials: 'Testimonials',
  metrics: 'Quality dashboard',
  'how-we-test': 'How we test',
  'test-history': 'Test history',
  analytics: 'Site analytics',
  about: 'About me',
  running: 'Running',
  charity: 'Giving back',
  contact: 'Contact',
};
const LINKEDIN = 'https://linkedin.com/in/shane-sweeney-37a934135';
const GITHUB = 'https://github.com/shane24sweeney';

const content = (name) => JSON.parse(readFileSync(new URL(`content/${name}.json`, root), 'utf8'));

const escape = (text) =>
  String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** **double asterisks** mark bold phrases, as in the app. */
const rich = (text) => escape(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
const list = (items) => `<ul>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`;

const profile = content('profile');
const intro = `<p><strong>${escape(profile.name)}</strong>, ${escape(profile.headline)}. ${escape(profile.meta)}.</p>`;

const bodies = {
  home: () =>
    [
      `<h1>${escape(profile.name)}</h1>`,
      `<p>${escape(profile.headline)} · ${escape(profile.meta)}</p>`,
      `<p>${escape(profile.openTo)}</p>`,
      `<h2>${escape(profile.summaryTitle)}</h2>`,
      ...profile.summary.map((paragraph) => `<p>${rich(paragraph)}</p>`),
      `<h2>${escape(profile.strengthsTitle)}</h2>`,
      list(profile.strengths.map(escape)),
      `<h2>${escape(profile.highlightsTitle)}</h2>`,
      `<p>${escape(profile.frameworks)}</p>`,
      list(profile.highlights.map(({ label, text }) => `<strong>${escape(label)}:</strong> ${escape(text)}`)),
    ].join(''),

  about: () => {
    const { essay, signature } = content('about');
    const paragraphs = essay.split(/\n\s*\n/).map((paragraph) => `<p>${escape(paragraph)}</p>`).join('');
    return `<h1>About Shane</h1>${paragraphs}<p>${escape(signature)}</p>`;
  },

  contact: () =>
    `<h1>Send me a message.</h1>${intro}<p>The contact form needs JavaScript. You can also reach me on ` +
    `<a href="https://linkedin.com/in/shane-sweeney-37a934135">LinkedIn</a>.</p>`,

  resume: () =>
    [
      `<h1>Professional Experience</h1>`,
      intro,
      ...content('resume').map((entry) =>
        [
          `<h2>${escape(entry.role)} - ${escape(entry.company)}${entry.contractVia ? ` (Contract via ${escape(entry.contractVia)})` : ''}</h2>`,
          entry.dates ? `<p>${escape(entry.dates)}</p>` : '',
          entry.meta ? `<p>${escape(entry.meta)}</p>` : '',
          entry.summary ? `<p>${escape(entry.summary)}</p>` : '',
          entry.highlights.length ? list(entry.highlights.map(escape)) : '',
        ].join(''),
      ),
    ].join(''),

  testimonials: () =>
    `<h1>Testimonials</h1>` +
    content('testimonials')
      .map(({ name, title, recommendation }) => `<blockquote><p>${escape(recommendation)}</p><p>${escape(name)}, ${escape(title)}</p></blockquote>`)
      .join(''),

  education: () =>
    `<h1>Education</h1>${list(content('education').map(({ degree, school }) => `${escape(degree)}, ${escape(school)}`))}`,

  charity: () =>
    `<h1>Giving back</h1>${list(
      content('charity').map(({ title, link }) =>
        link ? `${escape(title)} (<a href="${escape(link.href)}">${escape(link.label)}</a>)` : escape(title),
      ),
    )}`,

  metrics: () =>
    `<h1>Quality dashboard</h1><p>How this site is built and tested, updated every day: unit and API tests with code ` +
    `coverage, end-to-end tests on desktop and phones, the live site, and a load test.</p>` +
    `<p><a href="https://shane24sweeney.github.io/aboutshane/">The daily quality report</a></p>`,

  'how-we-test': () =>
    `<h1>How we test</h1><p>The strategy behind the quality dashboard, told with three ideas from Einstein's 1905 papers: ` +
    `relativity (the same rules in every browser, screen, time zone and network), time dilation (tests that slow, shift and ` +
    `fast-forward time) and Brownian motion (reading flaky tests as a measured rate). With daily recordings of the tests ` +
    `running on a desktop, an iPhone, an Android phone and Firefox, for accessibility, security and time.</p>` +
    `<p>Also: the test automation pyramid, counted from the daily report, and a self-assessment against the five TMMi ` +
    `(Test Maturity Model integration) levels.</p>` +
    `<blockquote><p>Life is like riding a bicycle. To keep your balance, you must keep moving.</p></blockquote>` +
    `<p>Albert Einstein, in a letter to his son Eduard, 1930</p>` +
    `<blockquote><p>Ancora imparo (I am still learning).</p></blockquote><p>Traditionally attributed to Michelangelo</p>`,

  'test-history': () =>
    `<h1>Test history</h1><p>Every daily test run's results, kept for good, so any figure on this site can be checked ` +
    `against the run that produced it: each day's result, checks, flaky tests, devices and code coverage, with links to ` +
    `that day's figures and its GitHub Actions run.</p>` +
    `<p><a href="https://shane24sweeney.github.io/aboutshane/">The daily quality report</a></p>`,

  analytics: () =>
    `<h1>Site analytics</h1><p>Who visits this site, from where (the US or abroad), and how fast it is for them, from ` +
    `Google Analytics, AWS CloudWatch and the daily load test.</p>`,

  running: () => {
    const { intro: runningIntro, profile: athlinks, races } = content('running');
    return (
      `<h1>Running</h1><p>${escape(runningIntro)}</p>` +
      list(
        races.map(
          ({ date, event, location, distance, time, pace, place, finishers }) =>
            `${escape(date)}: ${escape(event)}, ${escape(location)}. ${escape(distance)} in ${escape(time)} ` +
            `(${escape(pace)} /mi), ${place} of ${finishers} overall`,
        ),
      ) +
      `<p><a href="${escape(athlinks.href)}">${escape(athlinks.label)}</a></p>`
    );
  },
};

const menu = `<nav aria-label="Site pages"><ul>${Object.entries(LABELS)
  .map(([page, label]) => `<li><a href="/${page}">${escape(label)}</a></li>`)
  .join('')}</ul></nav>`;
const footer =
  `<footer><p><a href="${LINKEDIN}">LinkedIn</a> · <a href="${GITHUB}">GitHub</a> · <a href="/contact">Contact</a></p>` +
  `<p><a href="/sitemap.xml">Site map</a></p></footer>`;

/** Who Shane is, for search engines: schema.org Person and WebSite, as JSON-LD. */
function structuredData() {
  const location = profile.meta.split('·').pop().trim(); // "Kennesaw, GA"
  const [locality, region] = location.split(',').map((part) => part.trim());
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Person',
        '@id': `${SITE}/#shane`,
        name: profile.name,
        jobTitle: profile.headline.split(' · '),
        description: profile.summary[0].replace(/\*\*/g, ''),
        url: `${SITE}/home`,
        image: `${SITE}/og-image.png`,
        address: { '@type': 'PostalAddress', addressLocality: locality, addressRegion: region, addressCountry: 'US' },
        knowsAbout: profile.strengths,
        sameAs: [LINKEDIN, GITHUB, content('running').profile.href],
      },
      { '@type': 'WebSite', '@id': `${SITE}/#site`, name: profile.name, url: `${SITE}/home`, publisher: { '@id': `${SITE}/#shane` } },
    ],
  };
  // "<" escaped so nothing in the content can end the <script> early.
  return `<script type="application/ld+json">${JSON.stringify(graph).replaceAll('<', '\\u003c')}</script>`;
}

const template = readFileSync(new URL('index.html', build), 'utf8')
  // A second run starts from an already pre-rendered index.html: drop the structured data it added.
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '');
const noscript = /<noscript>[\s\S]*?<\/noscript>/;
if (!noscript.test(template)) throw new Error('frontend/build/index.html has no <noscript> to fill');
if (!template.includes('</head>')) throw new Error('frontend/build/index.html has no </head>');
const render = (page) => {
  const url = `${SITE}/${page}`;
  return template
    .replace('<link rel="canonical" href="https://selenium-automation.com/home" />', `<link rel="canonical" href="${url}" />`)
    .replace('<meta property="og:url" content="https://selenium-automation.com/home" />', `<meta property="og:url" content="${url}" />`)
    .replace('</head>', `${structuredData()}</head>`)
    .replace(noscript, `<noscript>${menu}<main>${bodies[page]()}<p>Turn on JavaScript for the full site.</p></main>${footer}</noscript>`);
};
for (const page of PAGES) {
  mkdirSync(new URL(`${page}/`, build), { recursive: true });
  writeFileSync(new URL(`${page}/index.html`, build), render(page));
}
// The bare domain is what people type and what site checkers test: give it the home page.
writeFileSync(new URL('index.html', build), render('home'));

const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  new URL('sitemap.xml', build),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    PAGES.map((page) => `  <url><loc>${SITE}/${page}</loc><lastmod>${today}</lastmod><priority>${page === 'home' ? '1.0' : '0.8'}</priority></url>\n`).join('') +
    `</urlset>\n`,
);
console.log(`Pre-rendered ${PAGES.length} pages and the root into frontend/build/, with sitemap.xml`);
