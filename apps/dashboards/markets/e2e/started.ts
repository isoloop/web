import { expect, type Page } from '@playwright/test';

/** How long no widget's worker may have been held up before the page counts as started. */
const STEADY_MS = 1_000;

/**
 * Waits until the page has started: every widget shows data and, on Isoloop,
 * no isolate's worker has been blocked for a second. A pool's first renders
 * and draws share one worker and can hold it for seconds on a slow machine,
 * most of all in WebKit. Until they're done, its widgets answer nothing.
 */
export async function started(page: Page): Promise<void> {
  let since: number | undefined;
  await expect
    .poll(
      async () => {
        const steady = await page.evaluate(() => {
          const slots = document.querySelectorAll('[data-slot]').length;
          if (slots === 0 || window.slotsWithData() < slots) return false;
          // Only the Isoloop builds have a kernel. It shows an isolate as
          // blocked after 400 ms without a beat; `lagMs` tells of a block that
          // ended just before the last beat.
          const kernel = 'kernel' in window ? window.kernel : undefined;
          return (kernel?.isolates() ?? []).every((i) => i.state === 'running' && i.lagMs < 400);
        });
        if (!steady) since = undefined;
        else since ??= performance.now();
        return since === undefined ? 0 : performance.now() - since;
      },
      { message: 'the page has started', timeout: 20_000, intervals: [100] },
    )
    .toBeGreaterThanOrEqual(STEADY_MS);
}
