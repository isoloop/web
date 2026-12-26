// What a run puts away however it ends: its servers, its browsers and its
// temporary folder. All of it in one go, without handing control back, so
// nothing the run was still doing can start something new meanwhile.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';

interface Program {
  id: number;
  group: number;
  args: string;
}

/** Every program that runs now, without those that have ended and are only still listed. */
function programs(): Program[] {
  return readdirSync('/proc')
    .filter((d) => /^\d+$/.test(d))
    .flatMap((id) => {
      try {
        // After the name, which can hold anything: the state, the parent and the group.
        const stat = readFileSync(`/proc/${id}/stat`, 'utf8').split(') ').at(-1)?.split(' ') ?? [];
        const args = readFileSync(`/proc/${id}/cmdline`, 'utf8');
        return stat[0] === 'Z' ? [] : [{ id: Number(id), group: Number(stat[2]), args }];
      } catch {
        // It ended meanwhile.
        return [];
      }
    });
}

/**
 * Ends the browsers on the profiles in `folder`, and waits until they're gone.
 * Not all of a browser's processes name the profile, but Playwright starts
 * each browser in a process group of its own: the whole group goes.
 */
export function endProgramsOn(folder: string): void {
  // Elsewhere Playwright ends its browsers itself as this process exits.
  if (!existsSync('/proc')) return;
  const own = programs().find((p) => p.id === process.pid)?.group;
  const named = programs().filter((p) => p.id !== process.pid && p.args.includes(folder));
  const ids = new Set(named.map((p) => p.id));
  const groups = new Set(named.map((p) => p.group).filter((g) => g !== own));
  // Two seconds at most: a killed program is gone in milliseconds.
  for (let i = 0; i < 100; i += 1) {
    const left = programs().filter((p) => ids.has(p.id) || groups.has(p.group));
    if (left.length === 0) return;
    for (const { id } of left)
      try {
        process.kill(id, 'SIGKILL');
      } catch {
        // It ended meanwhile, or isn't this user's.
      }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
}

/** Removes a folder no other program has, and ends the browsers in it first. */
export function removeFolder(folder: string): void {
  endProgramsOn(folder);
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

const CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

export class Cleanup {
  readonly #steps: (() => void)[] = [];

  /** Adds a step. Steps run once, the last one added first. */
  add(step: () => void): void {
    this.#steps.push(step);
  }

  /** Runs every step, whichever of them fails. */
  run(): void {
    for (let step = this.#steps.pop(); step; step = this.#steps.pop())
      try {
        step();
      } catch (e) {
        console.error('a step of the cleanup failed:', e);
      }
  }

  /** On Ctrl+C, a kill or a hangup: runs every step, and ends this process. */
  onSignals(): void {
    for (const [signal, code] of Object.entries(CODES))
      process.on(signal, () => {
        console.error(`stopped by ${signal}`);
        this.run();
        process.exit(code);
      });
  }
}
