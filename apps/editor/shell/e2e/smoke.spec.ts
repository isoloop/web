// The editor's skeleton on every engine (M9 A1): each remote starts where its
// URL parameter says, loaded through Module Federation, on the main thread or
// as an isolate through `mf:`; the engine's first `parse.progress` reaches the
// editor and the shell's status bar; the CSP is a header with the remotes'
// origins; and no `mf:` message is printed, since the shell, the loader entry
// and the editor remote share one exact Preact (decision 60).
import { LOCAL_BASES, originsOf } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

const MODES = [
  { editor: 'isolate', engine: 'isolate' },
  { editor: 'main', engine: 'main' },
  { editor: 'main', engine: 'isolate' },
  { editor: 'isolate', engine: 'main' },
] as const;
const WHERE = { main: 'main thread', isolate: 'isolate' } as const;

// The page's browser check probes for module workers with a `data:` worker
// (shared/browser-check.ts), which the CSP refuses; the probe has its answer
// by then. Nothing else may print an error, such as a CSP refusal. Chromium
// says "Creating a worker from 'data:,' violates…"; WebKit "Refused to load
// data:, because it does not appear in the worker-src directive…".
const probe = (m: { text: string }): boolean => m.text.includes('data:,') && /worker/i.test(m.text);

for (const modes of MODES) {
  test(`editor on the ${WHERE[modes.editor]}, engine on the ${WHERE[modes.engine]}`, async ({
    page,
    messages,
  }) => {
    // A worker runs under the policy of its own script's response, so the
    // header must be on the isolate bootstrap too, not only on the page. With
    // both parts on the main thread the only worker is the bus's.
    const isolated = modes.editor === 'isolate' || modes.engine === 'isolate';
    const workerScript = page.waitForResponse((r) =>
      (isolated ? /\/assets\/worker-[\w-]+\.js$/ : /\/assets\/bus-worker-[\w-]+\.js$/).test(
        new URL(r.url()).pathname,
      ),
    );
    const requested: string[] = [];
    page.on('request', (r) => requested.push(new URL(r.url()).pathname));
    const response = await page.goto(`./?editor=${modes.editor}&engine=${modes.engine}`);
    const policies = await Promise.all(
      [response, await workerScript].map(
        async (r) => (await r?.headerValue('content-security-policy')) ?? '',
      ),
    );
    for (const csp of policies) {
      for (const directive of ['worker-src', 'script-src']) {
        const sources = csp.split('; ').find((d) => d.startsWith(`${directive} `)) ?? '';
        for (const origin of originsOf(LOCAL_BASES)) expect(sources).toContain(origin);
      }
    }

    const status = page.getByRole('status');
    await expect(status.locator('[data-mode="editor"]')).toHaveText(
      `Editor: ${WHERE[modes.editor]}`,
    );
    await expect(status.locator('[data-mode="engine"]')).toHaveText(
      `Engine: ${WHERE[modes.engine]}`,
    );
    await expect(status.locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');

    // In an isolate, the editor renders into the surface's shadow root, which
    // Playwright's locators reach into.
    const editor = page.locator(`[data-surface="editor"] [data-part="editor"]`);
    await expect(editor).toHaveAttribute('data-where', modes.editor);
    await expect(editor.locator('output')).toHaveAttribute('data-engine', 'ready');

    await expect(status.locator('[data-mf-messages]')).toHaveAttribute('data-mf-messages', '0');
    expect(messages.filter((m) => m.text.includes('mf: '))).toEqual([]);
    expect(messages.filter((m) => m.type === 'error' && !probe(m))).toEqual([]);
    await expect(status.locator('[data-failure]')).toHaveCount(0);
    // Module Federation's runtime on the main thread loads only for a part there.
    const mainThread = requested.some((p) => /\/assets\/main-thread-[\w-]+\.js$/.test(p));
    expect(mainThread).toBe(modes.editor === 'main' || modes.engine === 'main');
  });
}
