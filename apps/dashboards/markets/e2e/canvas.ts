import { expect, type Locator } from '@playwright/test';

/**
 * What a chart's canvas shows, as a hash of its pixels, or null when nothing is
 * drawn on it. Null as well when Firefox couldn't read it: an isolate's canvas
 * is drawn on by a worker, and Firefox makes the page wait for that worker, up
 * to the limit playwright.config.ts sets, then reads it as blank.
 */
export async function picture(canvas: Locator): Promise<string | null> {
  return canvas.evaluate((el) => {
    if (!(el instanceof HTMLCanvasElement)) throw new Error('not a canvas');
    const { clientWidth: width, clientHeight: height } = el;
    if (width === 0 || height === 0) return null;
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    if (!ctx) throw new Error('no 2D context');
    ctx.drawImage(el, 0, 0, width, height);
    let hash = 0;
    let drawn = false;
    for (const v of new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)) {
      if (v !== 0) drawn = true;
      hash = (Math.imul(hash, 31) + v) | 0;
    }
    return drawn ? String(hash) : null;
  });
}

/** Waits until the canvas shows something, and returns it. */
export async function drawnPicture(canvas: Locator): Promise<string> {
  let now: string | null = null;
  await expect
    .poll(
      async () => {
        now = await picture(canvas);
        return now;
      },
      { message: 'the canvas shows a picture', timeout: 10_000 },
    )
    .not.toBeNull();
  return now ?? '';
}

/** Waits until the canvas shows a picture other than `before`; a blank one doesn't count. */
export async function changesFrom(canvas: Locator, before: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const now = await picture(canvas);
        return now !== null && now !== before;
      },
      { message: 'the canvas shows a new picture', timeout: 10_000 },
    )
    .toBe(true);
}

/** Waits until a chart draws: until its canvas's pixels change. */
export async function draws(canvas: Locator): Promise<void> {
  await changesFrom(canvas, await drawnPicture(canvas));
}
