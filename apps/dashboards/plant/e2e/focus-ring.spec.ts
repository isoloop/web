import { expect, test } from '@playwright/test';
import { stopsOn, WEBKIT_STOPS } from './scope';

// The switches clip anything outside them (`overflow: hidden`), so a link's
// focus ring has to be drawn inside the link (isoloop/web#495). Native has no
// placement links, so the Isoloop build is checked too.
for (const build of ['isoloop', 'native'] as const) {
  test(`${build}: each switch link shows its whole focus ring`, async ({ page, browserName }) => {
    test.skip(stopsOn(browserName, build), WEBKIT_STOPS);
    await page.goto(`/${build}/`);
    const links = page.locator('.page header .seg-items > a');
    // The other side and the other rates; on Isoloop, the other placements too.
    await expect
      .poll(async () => links.count())
      .toBeGreaterThanOrEqual(build === 'isoloop' ? 8 : 4);
    const count = await links.count();
    const all = Array.from({ length: count }, (_, i) => i);
    await all.reduce(async (previous, i) => {
      await previous;
      const link = links.nth(i);
      // Tab past whatever sits between this link and the one before it.
      await expect(async () => {
        await page.keyboard.press('Tab');
        expect(await link.evaluate((el) => el === document.activeElement)).toBe(true);
      }).toPass({ intervals: [0], timeout: 10_000 });
      const ring = await link.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          style: s.outlineStyle,
          width: parseFloat(s.outlineWidth),
          offset: parseFloat(s.outlineOffset),
        };
      });
      const name = await link.textContent();
      expect(ring.style, `${name}: ring style`).toBe('solid');
      expect(ring.width, `${name}: ring width`).toBeGreaterThanOrEqual(2);
      expect(ring.offset + ring.width, `${name}: ring outside the link`).toBeLessThanOrEqual(0);
      // The ring is only whole when the link itself is inside the switch.
      const past = await link.evaluate((el) => {
        const group = el.parentElement;
        if (!group) throw new Error('a switch link without a group');
        const l = el.getBoundingClientRect();
        const g = group.getBoundingClientRect();
        return Math.max(g.left - l.left, g.top - l.top, l.right - g.right, l.bottom - g.bottom);
      });
      expect(past, `${name}: px of the link outside its switch`).toBeLessThanOrEqual(0.5);
    }, Promise.resolve());
  });
}
