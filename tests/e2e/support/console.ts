import type { Page } from '@playwright/test';

/**
 * Records what a page writes to the browser console as errors (console.error and uncaught
 * exceptions), less the few messages that come from the browser itself rather than the site.
 * Used by the regression suite (regression/navigation.spec.ts) and against the live site each
 * morning (smoke/production-console.spec.ts).
 */
export function recordConsoleErrors(page: Page, siteHost: string) {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(error.message));
  return () => errors.filter((text) => !fromTheBrowser(text, siteHost));
}

/**
 * Opening the next page cancels any prefetch still in flight, and WebKit logs each cancelled fetch
 * as "Fetch API cannot load <url> due to access control checks." (Playwright may hand over only
 * the part after "http:/"). A request to this site's own origin can't really fail access control,
 * so that is a cancellation, not an error; one to another host still counts.
 * WebKit's own video controls (the recordings) log their missing built-in icons in Playwright's
 * WebKit build; that comes from the browser, not the site.
 */
function fromTheBrowser(text: string, siteHost: string) {
  const cancelledFetch = text.endsWith(' due to access control checks.') && text.includes(`/${siteHost}/`);
  const webkitMediaControls = /^Button failed to load, iconName = [a-z-]+-placard\b/.test(text);
  return cancelledFetch || webkitMediaControls;
}
