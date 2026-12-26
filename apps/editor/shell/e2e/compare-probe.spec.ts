// The comparison's probe (comparison/probe.ts) reads a build's own stop from the
// page's markers: a page that says it stopped is that build's result. The markers
// are put in by hand; crash.spec.ts and storage-full.spec.ts cover the app setting them.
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
