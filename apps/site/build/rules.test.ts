import { describe, expect, it } from 'vitest';
import { NOINDEX, withNoindex } from './rules.ts';

describe('withNoindex', () => {
  it("puts noindex first in the board's head, once", () => {
    const out = withNoindex('<html><head><title>T</title></head><body><head></body></html>');
    expect(out.indexOf(NOINDEX)).toBeGreaterThan(out.indexOf('<head>'));
    expect(out.indexOf(NOINDEX)).toBeLessThan(out.indexOf('<title>'));
    expect(out.split(NOINDEX)).toHaveLength(2);
  });

  it('fails a page with no head', () => {
    expect(() => withNoindex('<html><body></body></html>')).toThrow(/no <head>/);
  });
});
