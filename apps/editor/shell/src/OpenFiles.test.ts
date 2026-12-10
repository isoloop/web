import { describe, expect, it } from 'vitest';
import { keptText } from './OpenFiles.tsx';

describe('keptText', () => {
  it('says what each file.keep answer means', () => {
    expect(keptText({ path: 'editor/files/x' })).toMatch(/^Kept/);
    expect(keptText({ refused: 'no_space' })).toMatch(/^Not enough storage/);
    expect(keptText({ refused: 'no_opfs' })).toMatch(/no storage/);
    expect(keptText({ refused: 'not_open' })).toMatch(/no longer open/);
    expect(keptText({ refused: 'failed' })).toBe(
      "The file couldn't be kept. If its name is very long or has unusual characters, rename it and try again.",
    );
  });
});
