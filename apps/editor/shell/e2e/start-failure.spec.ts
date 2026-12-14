// A remote that can't start says so in the status bar, wherever it runs: on
// the main thread the load rejects; as an isolate the kernel crashes and
// restarts it until it's `failed`. Two faults: the remote entry unreachable,
// and an entry that isn't a Module Federation container. The other part runs
// as an isolate and starts as usual.
import type { BrowserContext } from '@playwright/test';
import { LOCAL_BASES, PORTS, type RemoteName } from '../src/remotes.ts';
import { expect, test } from './fixtures.ts';

const PARTS: readonly RemoteName[] = ['engine', 'editor'];
const MODES = ['main', 'isolate'] as const;
type Fault = 'unreachable' | 'not-federation';
const FAULTS: readonly (readonly [Fault, string])[] = [
  ['unreachable', 'the remote entry unreachable'],
  ['not-federation', 'a remote entry that is not a federation container'],
];

/**
 * What each fault's message says, so each case is known to fail where it
 * should: as an isolate, the `mf` scheme's loader, which refuses an entry
 * without `init` and `get` before the federation runtime uses it (decision
 * 52); on the main thread, the federation runtime itself.
 */
const SAYS: Readonly<Record<(typeof MODES)[number], Readonly<Record<Fault, RegExp>>>> = {
  isolate: {
    unreachable: /mf: could not load \.\/\w+\.isolate from remote "\w+"/,
    'not-federation': /mf: remote "\w+" \(\S+\) isn't an ES module entry/,
  },
  main: {
    unreachable: /Failed to load script resources/,
    'not-federation': /does not contain "init"/,
  },
};

/** Breaks `part`'s remote entry, in the page and in every worker; returns how many requests it caught. */
async function breakRemote(
  context: BrowserContext,
  part: RemoteName,
  fault: Fault,
): Promise<() => number> {
  let caught = 0;
  await context.route(new URL('remoteEntry.js', LOCAL_BASES[part]).href, (route) => {
    caught += 1;
    if (fault === 'unreachable') return route.abort('connectionrefused');
    return route.fulfill({
      status: 200,
      contentType: 'text/javascript',
      // The shell's origin, as the remote's own server allows (scripts/serve.ts).
      headers: { 'Access-Control-Allow-Origin': `http://localhost:${PORTS.shell}` },
      body: 'export const nope = 1;\n',
    });
  });
  return () => caught;
}

for (const part of PARTS)
  for (const mode of MODES)
    for (const [fault, what] of FAULTS) {
      test(`the ${part} on the ${mode === 'main' ? 'main thread' : 'isolate'}, with ${what}, shows why it didn't start`, async ({
        context,
        page,
      }) => {
        const caught = await breakRemote(context, part, fault);
        const other = part === 'engine' ? 'editor' : 'engine';
        await page.goto(`./?${part}=${mode}&${other}=isolate`);

        const failures = page.getByRole('status').locator('[data-failure]');
        const failure = page.getByRole('status').locator(`[data-failure="${part}"]`);
        // As an isolate: a crash, three restarts with backoff (about 1.75 s), then `failed`.
        await expect(failure).toHaveText(new RegExp(`^The ${part} didn’t start: \\S`), {
          timeout: 30_000,
        });
        await expect(failure).toHaveText(SAYS[mode][fault]);
        expect(caught()).toBeGreaterThan(0);
        // A failed engine no longer shows as starting.
        if (part === 'engine')
          await expect(page.getByRole('status').locator('[data-engine]')).toHaveCount(0);
        // The other part starts as usual, and the failure still names only the broken one.
        if (other === 'editor')
          await expect(
            page.locator('[data-surface="editor"] [data-part="editor"]'),
          ).toHaveAttribute('data-where', 'isolate');
        else
          await expect(page.getByRole('status').locator('[data-engine]')).toHaveAttribute(
            'data-engine',
            'ready',
          );
        await expect(failure).toHaveText(new RegExp(`^The ${part} didn’t start: `));
        await expect(failures).toHaveCount(1);
      });
    }

for (const mode of MODES)
  test(`both parts on the ${mode === 'main' ? 'main thread' : 'isolate'}, both unreachable, show both failures`, async ({
    context,
    page,
  }) => {
    const caught = await Promise.all(
      PARTS.map((part) => breakRemote(context, part, 'unreachable')),
    );
    await page.goto(`./?editor=${mode}&engine=${mode}`);

    const status = page.getByRole('status');
    await Promise.all(
      PARTS.map((part) =>
        expect(status.locator(`[data-failure="${part}"]`)).toHaveText(
          new RegExp(`^The ${part} didn’t start: .*${SAYS[mode].unreachable.source}`),
          { timeout: 30_000 },
        ),
      ),
    );
    await expect(status.locator('[data-failure]')).toHaveCount(2);
    for (const count of caught) expect(count()).toBeGreaterThan(0);
  });
