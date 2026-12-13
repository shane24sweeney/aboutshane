import { expect, test } from '@playwright/test';
import { groupLink } from '../support/navigate';
import { recordReel } from './recorder';

// The desktop reel: end-to-end checks in Chrome. Also the Metrics page's "Watch the tests run".

const TITLES = [
  'the navigation opens every section',
  'site search opens a page from the keyboard',
  'the contact form says which fields are blank and sends nothing',
  'the testimonials carousel moves to the next testimonial',
  'the quality dashboard draws every test in 3D and finds a polluting test',
];

const reel = recordReel({
  slug: 'showcase',
  title: 'End to end, on a desktop',
  about: 'A visitor’s main journeys in Chrome: the menu, keyboard search, the contact form, the carousel and the dashboard.',
  titles: TITLES,
  realReport: true,
});

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
  await reel.poster();
  for (const [group, heading] of [
    ['Experience', 'Professional Experience'],
    ['Projects', 'Quality dashboard'],
    ['About', 'About Shane'],
    ['Contact', 'Send me a message.'],
  ] as const) {
    await groupLink(page, group).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await page.locator('body').press('/');
  const box = page.getByRole('combobox', { name: 'Search the site' });
  await expect(box).toBeFocused();
  await box.pressSequentially('Helen', { delay: 120 });
  const results = page.getByRole('listbox', { name: 'Search results' }).getByRole('option');
  await expect(results.first()).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(results.first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/running');
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  let sent = 0;
  await page.route('**/api/contact', (route) => {
    sent += 1;
    return route.fulfill({ status: 202, json: { status: 'received' } });
  });
  await page.goto('/contact');
  await page.getByLabel('Name').fill('   ');
  await page.getByLabel('E-mail').pressSequentially('jane@example.com', { delay: 40 });
  await page.getByLabel('Message').fill('   ');
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('Please enter your name.')).toBeVisible();
  await expect(page.getByText('Please enter a message.')).toBeVisible();
  expect(sent).toBe(0);
});

test(TITLES[3]!, async () => {
  const page = reel.page();
  await page.goto('/testimonials');
  const position = page.locator('.site-carousel-position');
  await expect(position).toHaveText(/^1 of /);
  await page.getByRole('button', { name: 'Pause slideshow' }).click();
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(position).toHaveText(/^2 of /);
});

test(TITLES[4]!, async () => {
  const page = reel.page();
  await page.goto('/metrics');
  await expect(page.getByTestId('test-grid-3d').locator('canvas')).toBeVisible();
  await page.waitForTimeout(1500);
  const section = page.getByRole('region', { name: 'Finding a polluting test: the Heavy Pill method' });
  await section.scrollIntoViewIfNeeded();
  // Start over also stops it playing by itself, so the clicks below decide the step.
  await section.getByRole('button', { name: 'Start over' }).click();
  for (let i = 0; i < 3; i += 1) await section.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByTestId('polluter-step')).toContainText('Run 4 of');
});
