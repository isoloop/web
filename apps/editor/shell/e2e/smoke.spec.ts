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
    const response = await page.goto(`./?editor=${modes.editor}&engine=${modes.engine}`);

    const csp = (await response?.headerValue('content-security-policy')) ?? '';
    for (const directive of ['worker-src', 'script-src']) {
      const sources = csp.split('; ').find((d) => d.startsWith(`${directive} `)) ?? '';
      for (const origin of originsOf(LOCAL_BASES)) expect(sources).toContain(origin);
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
  });
}
