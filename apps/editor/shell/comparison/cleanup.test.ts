import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cleanup, removeFolder } from './cleanup.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cleanup-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Whether a program runs: not one that has ended and is only still listed. */
const runs = (id: number): boolean => {
  try {
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${id}/status`, 'utf8'));
  } catch {
    return false;
  }
};

/** Like a run: a server, a browser on a profile in a folder, and work that never ends. */
const RUN = `
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cleanup, removeFolder } from ${JSON.stringify(new URL('./cleanup.ts', import.meta.url).href)};
const dir = process.argv[2];
const cleanup = new Cleanup();
cleanup.add(() => writeFileSync(dir + '/summary', 'written'));
cleanup.onSignals();
const server = spawn('sleep', ['30'], { stdio: 'ignore' });
cleanup.add(() => void server.kill('SIGTERM'));
mkdirSync(dir + '/profiles');
cleanup.add(() => removeFolder(dir + '/profiles'));
const browser = spawn('sh', ['-c', 'sleep 30; :', dir + '/profiles/one'], { stdio: 'ignore' });
writeFileSync(dir + '/profiles/a', '');
writeFileSync(dir + '/started', [server.pid, browser.pid].join(' '));
setInterval(() => {}, 1000);
`;

describe.skipIf(process.platform !== 'linux')(
  'a run that gets a signal',
  { timeout: 20_000 },
  () => {
    it.each([
      ['SIGINT', 130],
      ['SIGTERM', 143],
      ['SIGHUP', 129],
    ] as const)('ends on %s, with its servers, browsers and folder', async (signal, code) => {
      mkdirSync(join(dir, 'x'));
      writeFileSync(join(dir, 'x/run.ts'), RUN);
      const child = spawn('node', [join(dir, 'x/run.ts'), dir], { stdio: 'ignore' });
      const ended = new Promise((resolve) => {
        child.once('close', resolve);
      });
      await vi.waitFor(() => expect(existsSync(join(dir, 'started'))).toBe(true), 10_000);
      const programs = readFileSync(join(dir, 'started'), 'utf8').split(' ').map(Number);
      expect(programs.every(runs)).toBe(true);
      child.kill(signal);
      expect(await ended).toBe(code);
      await vi.waitFor(() => expect(programs.some(runs)).toBe(false), 5_000);
      expect(existsSync(join(dir, 'profiles'))).toBe(false);
      expect(existsSync(join(dir, 'summary'))).toBe(true);
    });
  },
);

describe.skipIf(process.platform !== 'linux')('removeFolder', () => {
  it('ends the processes of a browser that don’t name its profile first', async () => {
    const profiles = join(dir, 'profiles');
    // As a browser does: one process with the profile, and one without that keeps writing in it.
    const writer =
      'while :; do mkdir -p "$TO/cache"; echo x > "$TO/cache/$RANDOM"; done 2>/dev/null';
    const browser = spawn('bash', ['-c', `bash -c '${writer}' & wait`, `${profiles}/one`], {
      env: { ...process.env, TO: `${profiles}/one` },
      stdio: 'ignore',
      detached: true,
    });
    await vi.waitFor(() => expect(existsSync(join(profiles, 'one/cache'))).toBe(true), 5_000);
    try {
      removeFolder(profiles);
      await new Promise((resolve) => {
        setTimeout(resolve, 200);
      });
      expect(existsSync(profiles)).toBe(false);
    } finally {
      if (browser.pid !== undefined)
        try {
          process.kill(-browser.pid, 'SIGKILL');
        } catch {
          // Gone, as it should be.
        }
    }
  });
});

describe('Cleanup', () => {
  it('runs each step once, the last first, whichever fails', () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const done: number[] = [];
    const cleanup = new Cleanup();
    cleanup.add(() => done.push(1));
    cleanup.add(() => {
      throw new Error('no');
    });
    cleanup.add(() => done.push(3));
    cleanup.run();
    cleanup.run();
    expect(done).toEqual([3, 1]);
    expect(said).toHaveBeenCalledTimes(1);
    said.mockRestore();
  });
});
