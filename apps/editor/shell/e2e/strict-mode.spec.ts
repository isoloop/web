// The shell under React's StrictMode, in a development build, where the
// surface's effect runs twice: the parts start, stop and start again at once.
// Each pair of modes must end with both parts running, one editor in the
// surface, and no failure (src/parts.ts).
import { PORTS } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

const MODES = [
  { editor: 'isolate', engine: 'isolate' },
  { editor: 'main', engine: 'main' },
  { editor: 'main', engine: 'isolate' },
  { editor: 'isolate', engine: 'main' },
] as const;

// The browser check's `data:` worker probe, refused by the CSP (smoke.spec.ts).
const probe = (m: { text: string }): boolean => m.text.includes('data:,') && /worker/i.test(m.text);

test.use({ baseURL: `http://localhost:${PORTS.shellDev}/` });

for (const modes of MODES) {
  test(`under StrictMode, the editor on ${modes.editor} and the engine on ${modes.engine} both run`, async ({
    page,
    messages,
  }) => {
    await page.goto(`./?editor=${modes.editor}&engine=${modes.engine}`);

    const status = page.getByRole('status');
    await expect(status.locator('[data-engine]')).toHaveAttribute('data-engine', 'ready');
    const editor = page.locator('[data-surface="editor"] [data-part="editor"]');
    await expect(editor.locator('output')).toHaveAttribute('data-engine', 'ready');
    await expect(editor).toHaveAttribute('data-where', modes.editor);

    // Still there once both starts have settled: a stop from the first start
    // that ran late would have emptied the surface or stopped the isolates.
    await expect(status.locator('[data-failure]')).toHaveCount(0);
    await expect(editor).toHaveCount(1);
    await expect(editor.locator('output')).toHaveAttribute('data-engine', 'ready');
    expect(messages.filter((m) => m.type === 'error' && !probe(m))).toEqual([]);
  });
}
