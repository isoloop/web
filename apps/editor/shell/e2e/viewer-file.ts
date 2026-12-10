// The input viewer's E2E helpers: a 200 MB file made in the page and opened
// on the bus, and scrolling the viewer to a line.
import type { Locator, Page } from '@playwright/test';
import { expect } from './fixtures.ts';

/** About 200 MB of NDJSON, built in 1 MB pieces so the page never holds one 200 MB string. */
export const TARGET_BYTES = 200 * 1024 * 1024;
/** The bus's cap on a record or a reply. */
export const MAX_REPLY_BYTES = 256 * 1024;

export type Opened = { size: number; lines: number };

/** Builds the file in the page and publishes it on `file.opened`. Line n holds `"n":<n>`. */
export async function openBigFile(page: Page): Promise<Opened> {
  return page.evaluate(async (target) => {
    type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
    const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
      kernel: Kernel;
      topics: Record<string, unknown> & { newFileId: () => string };
    };
    const levels = ['info', 'warn', 'error'];
    const services = ['api', 'auth', 'billing', 'search'];
    const parts: Blob[] = [];
    let size = 0;
    let n = 0;
    while (size < target) {
      const chunk: string[] = [];
      let bytes = 0;
      while (bytes < 1024 * 1024) {
        n += 1;
        const line = JSON.stringify({
          n,
          ts: 1_700_000_000_000 + n,
          level: levels[n % 3],
          service: services[n % 4],
          msg: `request ${n} handled in ${n % 97} ms ${'x'.repeat(80)}`,
        });
        chunk.push(line);
        bytes += line.length + 1;
      }
      const blob = new Blob([`${chunk.join('\n')}\n`]);
      parts.push(blob);
      size += blob.size;
    }
    const file = new File(parts, 'big.ndjson');
    await kernel.publish(topics['fileOpened'], {
      id: topics.newFileId(),
      name: file.name,
      size: file.size,
      file,
    });
    return { size: file.size, lines: n };
  }, TARGET_BYTES);
}

export const viewer = (page: Page): Locator => page.locator('[data-viewer="input"]');
const port = (page: Page): Locator => viewer(page).locator('.viewer-port');
export const total = async (page: Page): Promise<number> =>
  Number(await viewer(page).getAttribute('data-total'));

/** Scrolls so `line` (1-based) is at the top, and waits for it to show its own text. */
export async function scrollTo(page: Page, line: number): Promise<void> {
  const lines = await total(page);
  await port(page).evaluate(
    (el, at) => {
      // As geometry.ts's scrollTopFor: 20 px rows, a 600 px view, 8M px at most.
      const ROW = 20;
      const VIEW = 600;
      const full = at.lines * ROW;
      const room = Math.max(0, Math.min(full, 8_000_000) - VIEW);
      const fullRoom = Math.max(0, full - VIEW);
      el.scrollTop =
        fullRoom === 0 ? 0 : (Math.min((at.line - 1) * ROW, fullRoom) / fullRoom) * room;
    },
    { line, lines },
  );
  const row = viewer(page).locator(`.viewer-row[data-line="${line}"]`);
  await expect(row.locator('.viewer-text')).toContainText(`{"n":${line},`, { timeout: 15_000 });
}

/**
 * Publishes a small file on `file.opened`: `lines` lines, line n holding
 * `{"n":<n>,"f":"<tag>"}`, or an empty file for 0.
 * @returns The id it was opened with.
 */
export async function openTagged(page: Page, tag: string, lines: number): Promise<string> {
  return page.evaluate(
    async (want) => {
      type Kernel = { publish(topic: unknown, value: unknown): Promise<void> };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- set by the E2E build (src/main.tsx)
      const { kernel, topics } = Reflect.get(globalThis, 'editorE2E') as {
        kernel: Kernel;
        topics: Record<string, unknown> & { newFileId: () => string };
      };
      const text = Array.from({ length: want.lines }, (_, i) =>
        JSON.stringify({ n: i + 1, f: want.tag, msg: 'y'.repeat(60) }),
      );
      const file = new File(want.lines === 0 ? [] : [`${text.join('\n')}\n`], `${want.tag}.ndjson`);
      const id = topics.newFileId();
      await kernel.publish(topics['fileOpened'], { id, name: file.name, size: file.size, file });
      return id;
    },
    { tag, lines },
  );
}
