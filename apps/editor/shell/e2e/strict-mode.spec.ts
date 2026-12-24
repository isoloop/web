// The shell under React's StrictMode (M9 A1b, decision 74). This spec runs on
// a development build of the shell (playwright.config.ts), where StrictMode
// mounts, unmounts and mounts again, so each part in an isolate is spawned,
// stopped and spawned again at once under the same id (isoloop/isoloop#648).
// In every mode pair the status bar and the editor both hear the engine's
// progress, for a file opened after the remount too, and the editor reads
// the first input and output pages. With `?engine=main` the host's responder
// for `results.page` is registered once, at the module's start, so the
// remount never registers it a second time; the main-thread engine, loaded
// after the remount, starts once and answers through it. A detach and a new
// attach are covered by the unit tests of `holdResponder` and `fromKernel`.
import { mfChannel } from '../src/mf-channel.ts';
import { PORTS } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

const MODES = [
  { editor: 'isolate', engine: 'isolate' },
  { editor: 'main', engine: 'main' },
  { editor: 'main', engine: 'isolate' },
  { editor: 'isolate', engine: 'main' },
] as const;
const WHERE = { main: 'main thread', isolate: 'isolate' } as const;

/** The fault shows up on some loads only, so each pair loads the page more than once. */
const LOADS = 3;
const LINES = 500;

const ndjson = Array.from({ length: LINES }, (_, i) => JSON.stringify({ i, level: 'info' })).join(
  '\n',
);

// As in smoke.spec.ts: the page's browser check, which the CSP refuses.
const probe = (m: { text: string }): boolean => m.text.includes('data:,') && /worker/i.test(m.text);

test.use({ baseURL: `http://localhost:${PORTS.devShell}/` });

for (const modes of MODES) {
  test(`StrictMode: editor on the ${WHERE[modes.editor]}, engine on the ${WHERE[modes.engine]}`, async ({
    page,
    messages,
  }) => {
    // The status bar opens the page's `mf:` channel once per run of its
    // effect, so two of one name show that StrictMode ran the effects twice.
    // A production build, or a shell without StrictMode, opens one.
    await page.addInitScript((prefix) => {
      const Channel = BroadcastChannel;
      const mfChannels: string[] = [];
      Reflect.set(globalThis, 'mfChannels', mfChannels);
      globalThis.BroadcastChannel = class extends Channel {
        constructor(channel: string) {
          super(channel);
          if (channel.startsWith(prefix)) mfChannels.push(channel);
        }
      };
    }, mfChannel(''));

    const status = page.getByRole('status');
    const editor = page.locator('[data-surface="editor"] [data-part="editor"]');

    for (let load = 0; load < LOADS; load += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await page.goto(`./?editor=${modes.editor}&engine=${modes.engine}`);
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(status.locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(editor.locator('output')).toHaveAttribute('data-engine', 'ready');
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      const channels = await page.evaluate((): unknown => Reflect.get(globalThis, 'mfChannels'));
      expect(channels).toEqual([expect.any(String), expect.any(String)]);
      expect(new Set(Array.isArray(channels) ? channels : []).size).toBe(1);

      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await page.locator('input[type=file]').setInputFiles({
        name: 'picked.ndjson',
        mimeType: 'application/x-ndjson',
        buffer: Buffer.from(`${ndjson}\n`),
      });
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(status.locator('[data-engine]')).toHaveText(`${LINES} lines, 100% parsed`);
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(editor.locator('output')).toHaveText(`ready, ${LINES} lines parsed`);
      // The viewers' page reads end before the next load: WebKit logs an error
      // for a page that goes while its worker still reads a `File`.
      for (const list of ['input', 'output']) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one list after another
        await expect(
          editor.locator(`[data-viewer="${list}"] .viewer-row[data-line="1"]`),
        ).toContainText('"i":0');
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(editor.locator('.viewer-row[data-pending]')).toHaveCount(0);
      // oxlint-disable-next-line eslint/no-await-in-loop -- one load after another
      await expect(status.locator('[data-failure]')).toHaveCount(0);
    }
    expect(messages.filter((m) => m.type === 'error' && !probe(m))).toEqual([]);
  });
}
