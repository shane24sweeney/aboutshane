import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { recordReel } from './recorder';

// The accessibility reel: the keyboard alone, then axe's automated WCAG check.

const TITLES = [
  'the keyboard alone reaches the menu and opens a section',
  'axe finds no serious problems on the home page',
  'axe finds no serious problems on the contact form',
];

const reel = recordReel({
  slug: 'accessibility',
  title: 'Accessibility',
  about: 'Using the site with only a keyboard, with focus always visible, then axe checking each page against WCAG 2.1 A and AA.',
  titles: TITLES,
});

async function seriousViolations() {
  const results = await new AxeBuilder({ page: reel.page() }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id);
}

test(TITLES[0]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await expect(page.getByRole('heading', { level: 1, name: 'Shane James Sweeney' })).toBeVisible();
  await reel.poster();
  const projects = page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Projects', exact: true });
  // Tab forward until the Projects tile has focus, the way a keyboard user would.
  for (let i = 0; i < 25 && !(await projects.evaluate((el) => el === document.activeElement)); i += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
  }
  await expect(projects).toBeFocused();
  // Focus must be visible: the focused tile draws an outline or ring.
  const ring = await projects.evaluate((el) => {
    const style = getComputedStyle(el);
    return style.outlineStyle !== 'none' || style.boxShadow !== 'none';
  });
  expect(ring, 'the focused tile shows where focus is').toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Quality dashboard' })).toBeVisible();
});

test(TITLES[1]!, async () => {
  const page = reel.page();
  await page.goto('/home');
  await page.waitForLoadState('networkidle');
  expect(await seriousViolations()).toEqual([]);
});

test(TITLES[2]!, async () => {
  const page = reel.page();
  await page.goto('/contact');
  await page.waitForLoadState('networkidle');
  expect(await seriousViolations()).toEqual([]);
});
