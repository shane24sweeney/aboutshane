import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Checks a 3D view: drawn on a canvas where the browser has WebGL, otherwise the "can't draw 3D"
 * message (the page's table or list has the same numbers). Every browser in the suite has WebGL
 * (Firefox is given it in playwright.config.ts), so a browser losing it fails the test rather than
 * skipping the 3D checks. Only a run with NO_WEBGL=1, which turns WebGL off on purpose to check
 * the fallback, may lack it. Returns whether the view was drawn in 3D.
 */
export async function expect3D(page: Page, stage: Locator): Promise<boolean> {
  const webgl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl'));
  if (!webgl) {
    expect(process.env.NO_WEBGL, 'this browser has no WebGL, so the 3D view could not be tested').toBeTruthy();
    await expect(stage.getByText("This browser can't draw 3D.")).toBeVisible();
    return false;
  }
  await expect(stage.locator('canvas')).toBeVisible();
  return true;
}
