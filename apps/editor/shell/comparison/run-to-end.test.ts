// A program the runner starts ends with the runner, whatever it's doing.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runToEnd } from './loaded.ts';

const LOADED = new URL('loaded.ts', import.meta.url).href;

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'run-to-end-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const runs = (id: number): boolean => {
  try {
    // A program that ended is listed until its parent asks: state Z.
    return !readFileSync(`/proc/${id}/stat`, 'utf8').includes(') Z ');
  } catch {
    return false;
  }
};

describe.skipIf(process.platform !== 'linux')('runToEnd', () => {
  it('ends when the program does, gives its errors, and leaves no listener', async () => {
    const before = process.listenerCount('exit');
    await runToEnd('true', [], dir);
    await expect(runToEnd('sh', ['-c', 'echo broken >&2; exit 3'], dir)).rejects.toThrow('broken');
    expect(process.listenerCount('exit')).toBe(before);
  });
  it('ends the program, and what that one started, when this process is stopped', async () => {
    const id = join(dir, 'id');
    // A build starts programs of its own, and the runner leaves by `process.exit` (cleanup.ts).
    const runner = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      `import { runToEnd } from ${JSON.stringify(LOADED)};
       process.on('SIGTERM', () => process.exit(143));
       await runToEnd('sh', ['-c', 'sleep 60 & echo $! > id.new; mv id.new id; wait'], ${JSON.stringify(dir)});`,
    ]);
    await vi.waitFor(() => expect(existsSync(id)).toBe(true), 5_000);
    const started = Number(readFileSync(id, 'utf8'));
    expect(runs(started)).toBe(true);
    runner.kill('SIGTERM');
    await vi.waitFor(() => expect(runs(started)).toBe(false), 5_000);
  });
});
