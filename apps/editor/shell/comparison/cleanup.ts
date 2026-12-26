// What a run puts away however it ends: its servers, its browsers and its
// temporary folder. All of it at once, with no waiting in between, so nothing
// the run was still doing can start something new meanwhile.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';

/** Ends every program with `folder` in its command line: the browsers on the profiles in it. */
export function endProgramsOn(folder: string): void {
  // Elsewhere Playwright ends its browsers itself as this process exits.
  if (!existsSync('/proc')) return;
  for (const id of readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    try {
      const args = readFileSync(`/proc/${id}/cmdline`, 'utf8');
      if (Number(id) !== process.pid && args.includes(folder)) process.kill(Number(id), 'SIGKILL');
    } catch {
      // It ended by itself, or isn't this user's.
    }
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
