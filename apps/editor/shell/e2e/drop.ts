// Opening a file made in the page, as a user dropping it on the page's Files
// region (decision 99): the specs open files with the page's own controls, in
// every build, and read the id the page gave the file from the region.
import type { JSHandle, Locator, Page } from '@playwright/test';
import { expect } from './fixtures.ts';

export const filesRegion = (page: Page): Locator => page.getByRole('region', { name: 'Files' });

/**
 * Shows one view of the file controls, `Open` (pick a file, the stored
 * files) or `Generate`, with the switch at the top of the Files region.
 */
export const showView = (page: Page, view: 'Open' | 'Generate'): Promise<void> =>
  filesRegion(page)
    .getByRole('group', { name: 'Open or generate' })
    .getByRole('button', { name: view, exact: true })
    .click();

/** The id of the file the page has open, or null before any. */
export const currentId = (page: Page): Promise<string | null> =>
  filesRegion(page)
    .locator('[data-current]')
    .getAttribute('data-current', { timeout: 1_000 })
    .catch(() => null);

/**
 * Drops `file`, a `File` made in the page, on the Files region, once the
 * region has finished what it was doing (it ignores a drop while busy), and
 * waits until the page has opened it.
 * @returns The id the page opened it with.
 */
export async function dropFile(page: Page, file: JSHandle<File>): Promise<string> {
  const files = filesRegion(page);
  await expect(files.locator('[data-busy]')).toHaveCount(0, { timeout: 30_000 });
  const before = await currentId(page);
  const drop = await page.evaluateHandle((f) => {
    const data = new DataTransfer();
    data.items.add(f);
    return data;
  }, file);
  await files.dispatchEvent('drop', { dataTransfer: drop });
  let id: string | null = null;
  await expect
    .poll(async () => {
      id = await currentId(page);
      return id !== null && id !== before;
    })
    .toBe(true);
  if (id === null) throw new Error('no file open');
  return id;
}

/**
 * Drops `text` as a file named `name`.
 * @returns The id the page opened it with.
 */
export async function dropText(page: Page, text: string, name = 'dropped.ndjson'): Promise<string> {
  const file = await page.evaluateHandle(([body, fileName]) => new File([body], fileName), [
    text,
    name,
  ] as const);
  return dropFile(page, file);
}

/**
 * An init script: `crypto.randomUUID`, which the page's `newFileId` calls,
 * hands out the id in `globalThis.nextFileId` once, when one is set, so a
 * test knows the next file's id before the page opens it.
 */
export function nextIdShim(): void {
  const random = crypto.randomUUID.bind(crypto);
  crypto.randomUUID = () => {
    const next: unknown = Reflect.get(globalThis, 'nextFileId');
    if (typeof next !== 'string') return random();
    Reflect.deleteProperty(globalThis, 'nextFileId');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test's id in UUID form
    return next as ReturnType<typeof crypto.randomUUID>;
  };
}

/** Sets the id {@link nextIdShim} hands out next. */
export const setNextId = (page: Page, id: string): Promise<void> =>
  page.evaluate((next) => {
    Reflect.set(globalThis, 'nextFileId', next);
  }, id);
