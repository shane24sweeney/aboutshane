import type { Page } from '@playwright/test';

/**
 * The share (0 to 1) of pixels that differ between two PNG screenshots of the same size, counting
 * a pixel only when a colour channel moves by more than `tolerance` (0 to 255).
 *
 * Screenshots of a WebGL canvas aren't always byte-for-byte the same even when nothing on screen
 * has changed: Linux WebKit with CI's software rendering gave a different capture of a still
 * molecule, while the trace's screen recording showed no change at all (2026-12-14). Turning
 * changes 10 to 17% of the pixels between screenshots, so a small share separates the two.
 *
 * The images are decoded in a blank page of the same browser: the site's Content Security Policy
 * rightly refuses data: images from a script, and the tests need no image library this way.
 */
export async function changedShare(page: Page, a: Buffer, b: Buffer, tolerance = 16): Promise<number> {
  const blank = await page.context().newPage();
  try {
    return await blank.evaluate(
      async ({ first, second, tolerance }) => {
        const pixels = async (base64: string) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
          const canvas = new OffscreenCanvas(image.width, image.height);
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height);
        };
        const [x, y] = [await pixels(first), await pixels(second)];
        if (x.width !== y.width || x.height !== y.height) return 1;
        let changed = 0;
        for (let i = 0; i < x.data.length; i += 4) {
          for (let channel = 0; channel < 3; channel++) {
            if (Math.abs(x.data[i + channel]! - y.data[i + channel]!) > tolerance) {
              changed++;
              break;
            }
          }
        }
        return changed / (x.width * x.height);
      },
      { first: a.toString('base64'), second: b.toString('base64'), tolerance },
    );
  } finally {
    await blank.close();
  }
}
