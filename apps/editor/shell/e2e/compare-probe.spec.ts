// The comparison's probe (comparison/probe.ts) reads a build's own stop from the
// page's markers: a page that says it stopped is that build's result. The markers
// are put in by hand; crash.spec.ts and storage-full.spec.ts cover the app setting them.
//
// It also gives each change the frame that paints it. The builds change the page
// at different points of a frame: the native ones before it, the Isoloop one in
// an animation frame. The changes are put in by hand at both points.
import { installProbe } from '../comparison/probe.ts';
import { expect, test } from './fixtures.ts';

const MARKS = {
  'the engine stopped for good': [
    () => {
      const failure = document.createElement('span');
      failure.dataset['failure'] = '';
      failure.textContent = 'The engine stopped: too many crashes';
      document.querySelector('.status-bar')?.append(failure);
    },
    'The engine stopped: too many crashes',
  ],
  'the parse was refused': [
    () =>
      document
        .querySelector('[data-surface="editor"] output[data-engine]')
        ?.setAttribute('data-blocked', 'no_space'),
    'the parse was blocked: no_space',
  ],
} as const;

for (const [what, [mark, stop]] of Object.entries(MARKS))
  test(`the comparison's probe ends, and says why, when ${what}`, async ({ page }) => {
    await page.addInitScript(installProbe);
    await page.goto('native/');
    await page.locator('[data-surface="editor"] output[data-engine="ready"]').waitFor();
    await page.evaluate(() => window.compareProbe.arm({}));
    await page.evaluate(mark);
    await page.evaluate(() => window.compareProbe.ended);
    expect(await page.evaluate(() => window.compareProbe.snapshot())).toMatchObject({
      stop,
      problems: [],
    });
  });

test('the comparison’s probe gives a change made in a frame and one made before it the same painting frame', async ({
  page,
}) => {
  await page.addInitScript(installProbe);
  await page.goto('native/');
  await page.locator('[data-surface="editor"] output[data-engine="ready"]').waitFor();
  await page.evaluate(() => window.compareProbe.arm({ typing: true }));
  const [from, to] = await page.evaluate(async () => {
    const box = document.querySelector('[data-query]');
    const input = box?.querySelector('input');
    const output = document.querySelector('[data-viewer="output"]');
    const file = document.querySelector('input[type=file]');
    if (!box || !input || !output || !file) throw new Error('no query box, output or file input');
    // The probe hears these, and the page doesn't: only the test changes the text.
    for (const type of ['keydown', 'input', 'change'])
      window.addEventListener(type, (e) => e.stopImmediatePropagation(), true);
    const shown = document.createElement('p');
    shown.className = 'query-text';
    box.querySelector('.query-text')?.remove();
    box.append(shown);
    const press = (text: string): void => {
      input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
      input.value = text;
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page gets this function only
    const frame = (then?: () => void): Promise<number> =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          const at = performance.now();
          then?.();
          done(at);
        });
      });
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page gets this function only
    const until = (ms: number): Promise<void> =>
      new Promise((done) => {
        setTimeout(done, ms);
      });
    const row = document.createElement('p');
    row.className = 'viewer-row';
    row.dataset['line'] = '1';
    row.innerHTML = '<span class="viewer-text">a line</span>';
    file.dispatchEvent(new Event('change', { bubbles: true }));
    await frame();
    await until(0);
    press('one');
    shown.textContent = 'one';
    let after: Promise<number> | undefined;
    const start = await frame(() => {
      press('one two');
      shown.textContent = 'one two';
      output.append(row);
      after = frame();
    });
    const next = await after;
    await until(100);
    if (next === undefined) throw new Error('no second frame');
    return [start, next] as const;
  });
  const { keys, firstOutputRow, problems } = await page.evaluate(() =>
    window.compareProbe.snapshot(),
  );
  expect(problems).toEqual([]);
  expect(keys).toHaveLength(2);
  const [before, inside] = keys;
  expect(before?.changed).toBeLessThanOrEqual(from);
  expect(inside?.changed).toBeGreaterThanOrEqual(from);
  expect(firstOutputRow?.changed).toBeGreaterThanOrEqual(from);
  for (const at of [...keys.flatMap((k) => [k.painted, k.frame]), firstOutputRow?.painted]) {
    expect(at).toBeGreaterThanOrEqual(from);
    expect(at).toBeLessThan(to);
  }
});

test('the comparison’s probe gives a page read the frame that paints its rows, wherever in a frame they change', async ({
  page,
}) => {
  await page.addInitScript(installProbe);
  await page.goto('native/');
  await page.locator('[data-surface="editor"] output[data-engine="ready"]').waitFor();
  await page.evaluate(() =>
    window.compareProbe.arm({ scroll: { pxPerSec: 100, scrollMs: 50, jumps: 2, jumpMs: 50 } }),
  );
  const windows = await page.evaluate(async () => {
    const viewer = document.querySelector('[data-viewer="input"]');
    const file = document.querySelector('input[type=file]');
    if (!viewer || !file) throw new Error('no input viewer or file input');
    // The probe hears the open, and the page doesn't: only the test fills the viewer.
    window.addEventListener('change', (e) => e.stopImmediatePropagation(), true);
    const port = document.createElement('div');
    port.className = 'viewer-port';
    port.style.cssText = 'height: 100px; overflow: auto';
    const tall = document.createElement('div');
    tall.style.height = '100000px';
    const row = document.createElement('p');
    row.className = 'viewer-row';
    row.dataset['line'] = '1';
    port.append(tall);
    viewer.replaceChildren(port, row);
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page gets this function only
    const jumps = (): number => window.compareProbe.snapshot().jumps.length;
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page gets this function only
    const frame = (then?: () => void): Promise<number> =>
      new Promise((done) => {
        requestAnimationFrame(() => {
          const at = performance.now();
          then?.();
          done(at);
        });
      });
    const jumped = async (n: number): Promise<void> => {
      // oxlint-disable-next-line no-await-in-loop -- one frame at a time
      while (jumps() < n) await frame();
    };
    // The viewer marks how many pages came, and then the place its rows are for.
    const fill = (): void => {
      viewer.setAttribute('data-page-replies', String(jumps()));
      viewer.setAttribute('data-scroll-top', String(port.scrollTop));
    };
    file.dispatchEvent(new Event('change', { bubbles: true }));
    viewer.setAttribute('data-parsed-px', '100000');

    await jumped(1);
    await new Promise((done) => {
      setTimeout(done, 0);
    });
    fill();
    const before = [await frame(), await frame()];
    await jumped(2);
    let next: Promise<number> | undefined;
    const start = await frame(() => {
      fill();
      next = frame();
    });
    const inside = [start, await next];
    await frame();
    return [before, inside];
  });
  const { jumps, problems } = await page.evaluate(() => window.compareProbe.snapshot());
  expect(problems).toEqual([]);
  expect(jumps.length).toBeGreaterThanOrEqual(2);
  for (const [i, [from = NaN, to = NaN]] of windows.entries()) {
    expect(jumps[i]?.replies).toBe(1);
    expect(jumps[i]?.painted).toBeGreaterThanOrEqual(from);
    expect(jumps[i]?.painted).toBeLessThan(to);
  }
  expect(jumps[0]?.changed).toBeLessThanOrEqual(windows[0]?.[0] ?? NaN);
  expect(jumps[1]?.changed).toBeGreaterThanOrEqual(windows[1]?.[0] ?? NaN);
});
