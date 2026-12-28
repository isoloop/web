// Why text that comes from a worker is painted a frame later in Chromium than
// it could be (comparison/README.md). A page with an input, a worker that
// answers each key, and a running frame loop, with no Isoloop in it: Chromium
// gives the page the worker's answer only once the frame after the key is
// drawn. Its feature DeferRendererTasksAfterInput does that, as the same page
// with the feature off shows. Playwright's Chromium only, headless.
//
// A failure may only mean that a new Chromium changed this. Then check the
// sentences about it in comparison/README.md and comparison/results/README.md.
import { chromium } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const KEYS = 60;

declare global {
  interface Window {
    framesToAnswer?: number[];
  }
}

/** How many frames after each key the page painted the worker's answer: 1 is the key's own next frame. */
async function framesToAnswer(off: string): Promise<number[]> {
  // The switch replaces Playwright's own list, so both runs replace it.
  const browser = await chromium.launch({ args: [`--disable-features=${off}`] });
  try {
    const page = await browser.newPage();
    await page.setContent('<input><p></p>');
    await page.evaluate(() => {
      const input = document.querySelector('input');
      const text = document.querySelector('p');
      if (!input || !text) throw new Error('no input or text');
      const taken: number[] = [];
      window.framesToAnswer = taken;
      let frame = 0;
      const loop = (): void => {
        frame += 1;
        requestAnimationFrame(loop);
      };
      loop();
      const answer = 'onmessage = (e) => postMessage(e.data)';
      const worker = new Worker(URL.createObjectURL(new Blob([answer])));
      input.addEventListener('input', () => worker.postMessage(frame));
      worker.addEventListener('message', (e: MessageEvent<number>) => {
        text.textContent = input.value;
        // Changed outside a frame, so the next one paints it.
        taken.push(frame + 1 - e.data);
      });
      input.focus();
    });
    const start = performance.now();
    const pressed: Promise<void>[] = [];
    for (let i = 0; i < KEYS; i += 1) {
      // Spread over the frame, as the comparison's keys are.
      const due = start + i * 100 + ((i * 0.618) % 1) * (1_000 / 60);
      // oxlint-disable-next-line no-await-in-loop -- one key at a time
      await new Promise((done) => {
        setTimeout(done, Math.max(0, due - performance.now()));
      });
      pressed.push(page.keyboard.press('a'));
    }
    await Promise.all(pressed);
    const taken = (): Promise<number[]> => page.evaluate(() => window.framesToAnswer ?? []);
    await expect.poll(async () => (await taken()).length).toBe(KEYS);
    return await taken();
  } finally {
    await browser.close();
  }
}

const inOwnFrame = (taken: number[]): number => taken.filter((n) => n === 1).length;

test('Chromium holds a worker’s answer to a key back until the next frame is drawn', async ({
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Chromium’s own feature');
  test.setTimeout(60_000);
  // A name no feature has, for the same change of the switch.
  const asShipped = await framesToAnswer('NoSuchFeature');
  const without = await framesToAnswer('DeferRendererTasksAfterInput');
  test.info().annotations.push({
    type: 'answers painted in the key’s own next frame',
    description: `as shipped ${inOwnFrame(asShipped)} of ${KEYS}, without the feature ${inOwnFrame(without)}`,
  });
  expect(inOwnFrame(asShipped)).toBeLessThan(KEYS / 10);
  expect(inOwnFrame(without)).toBeGreaterThan(KEYS / 2);
});
