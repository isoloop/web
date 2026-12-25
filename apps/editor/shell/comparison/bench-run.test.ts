// Bench mode goes off again however bench-run.sh ends. The script runs whole,
// with stand-ins for `sudo` and `docker` first on the PATH that only write down
// how they were called, so nothing on this machine is switched or started.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SCRIPT = fileURLToPath(new URL('./bench-run.sh', import.meta.url));

/** Writes its call down. `docker run` waits to be stopped when told to, or ends with STUB_EXIT. */
const DOCKER = `#!/usr/bin/env bash
echo "docker $1" >> "$STUB_DIR/calls"
case "$1" in
  build) exit "\${STUB_BUILD:-0}" ;;
  run)
    printf '%s\\n' "$@" > "$STUB_DIR/args"
    if [ -n "\${STUB_WAIT:-}" ]; then
      touch "$STUB_DIR/client"
      sleep "\${STUB_CREATE:-0}"
      echo $$ > "$STUB_DIR/container"
      exec sleep 25
    fi
    exit "\${STUB_EXIT:-0}" ;;
  stop) kill "$(cat "$STUB_DIR/container")" ;; # fails when there's none yet
esac
`;
const SUDO = `#!/usr/bin/env bash
echo "sudo $*" >> "$STUB_DIR/calls"
if [ "$*" = "-n bench-mode on" ]; then
  sleep "\${STUB_SWITCH:-0}"
  echo "switched on" >> "$STUB_DIR/calls"
fi
# Like the real one, it says something: a closed log must not stop it.
echo "bench mode: $*"
[ "$*" != "-n bench-mode \${STUB_REFUSE:-}" ]
`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bench-run-'));
  mkdirSync(join(dir, 'bin'));
  writeFileSync(join(dir, 'bin/docker'), DOCKER, { mode: 0o755 });
  writeFileSync(join(dir, 'bin/sudo'), SUDO, { mode: 0o755 });
  clocks('2000000');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function clocks(max: string): void {
  const cpu = join(dir, 'cpu/cpu0/cpufreq');
  mkdirSync(cpu, { recursive: true });
  writeFileSync(join(cpu, 'scaling_min_freq'), '2000000\n');
  writeFileSync(join(cpu, 'scaling_max_freq'), `${max}\n`);
}

const calls = (): string[] =>
  existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [];

/** A signal, once `when` holds: to the script's whole group, or to the script `alone`. */
interface Kill {
  signal: NodeJS.Signals;
  when?: () => boolean;
  alone?: boolean;
}

/** Runs the script, kills it as told, and gives its exit code. */
async function run(
  mode: string,
  env: Record<string, string> = {},
  kill?: Kill,
): Promise<number | null> {
  const child = spawn(SCRIPT, [mode, '--rounds', '1'], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PATH: [join(dir, 'bin'), process.env['PATH']].join(delimiter),
      STUB_DIR: dir,
      BENCH_DIR: join(dir, 'bench'),
      BENCH_CPUFREQ: join(dir, 'cpu'),
      ...(kill ? { STUB_WAIT: '1' } : {}),
      ...env,
    },
  });
  const ended = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  if (kill) {
    const when = kill.when ?? (() => existsSync(join(dir, 'container')));
    // oxlint-disable-next-line no-await-in-loop -- one look at a time
    for (let i = 0; i < 200 && !when(); i += 1) await sleep(25);
    if (child.pid === undefined) throw new Error('the script didn’t start');
    process.kill(kill.alone ? child.pid : -child.pid, kill.signal);
  }
  return ended;
}

const ON = 'sudo -n bench-mode on';
const OFF = 'sudo -n bench-mode off';
const creating = (): boolean => existsSync(join(dir, 'client'));
const switching = (): boolean => calls().includes(ON);

// `flock` and the clocks' files are Linux's, as the bench machine is.
describe.skipIf(process.platform !== 'linux')('bench-run.sh', { timeout: 30_000 }, () => {
  it('turns bench mode on after the image is built, and off after the run', async () => {
    expect(await run('measured')).toBe(0);
    expect(calls()).toEqual(['docker build', ON, 'switched on', 'docker run', OFF]);
  });
  it('turns it off when the run fails, and fails too', async () => {
    expect(await run('measured', { STUB_EXIT: '9' })).toBe(9);
    expect(calls().at(-1)).toBe(OFF);
  });
  it('stops the container and turns it off on Ctrl+C and on a kill', async () => {
    for (const [signal, code] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
    ] as const) {
      rmSync(join(dir, 'calls'), { force: true });
      rmSync(join(dir, 'container'), { force: true });
      // oxlint-disable-next-line no-await-in-loop -- one run at a time
      expect(await run('measured', {}, { signal }), signal).toBe(code);
      expect(calls(), signal).toContain('docker stop');
      expect(calls().at(-1), signal).toBe(OFF);
    }
  });
  it('turns it off after a kill during the switch, once the switch is done', async () => {
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      rmSync(join(dir, 'calls'), { force: true });
      // oxlint-disable-next-line no-await-in-loop -- one run at a time
      await run('measured', { STUB_SWITCH: '0.5' }, { signal, when: switching });
      expect(calls(), signal).toEqual(['docker build', ON, 'switched on', OFF]);
    }
  });
  it('doesn’t wait for the whole run when killed before there’s a container', async () => {
    const from = Date.now();
    await run('measured', { STUB_CREATE: '1' }, { signal: 'SIGTERM', when: creating, alone: true });
    expect(Date.now() - from).toBeLessThan(10_000);
    expect(calls().at(-1)).toBe(OFF);
  });
  it('stops the run and turns it off when the overall limit is reached', async () => {
    const from = Date.now();
    expect(await run('measured', { BENCH_LIMIT: '1s', STUB_WAIT: '1' })).toBe(124);
    expect(Date.now() - from).toBeLessThan(10_000);
    expect(calls()).toContain('docker rm');
    expect(calls().at(-1)).toBe(OFF);
  });
  it('leaves everything alone when another bench run holds the lock', async () => {
    mkdirSync(join(dir, 'bench'));
    const lock = join(dir, 'bench/.lock');
    const holder = spawn('flock', [lock, 'sh', '-c', `touch '${dir}/held'; exec sleep 20`]);
    try {
      await vi.waitFor(() => expect(existsSync(join(dir, 'held'))).toBe(true), 5_000);
      expect(await run('measured')).toBe(1);
      expect(calls()).toEqual([]);
    } finally {
      holder.kill();
    }
  });
  it('turns it off when the switch itself fails halfway', async () => {
    expect(await run('measured', { STUB_REFUSE: 'on' })).toBe(1);
    expect(calls()).toEqual(['docker build', ON, 'switched on', OFF]);
  });
  it('fails when bench mode doesn’t go off', async () => {
    expect(await run('measured', { STUB_REFUSE: 'off' })).toBe(1);
    // The log's own process can finish after the script.
    await vi.waitFor(
      () =>
        expect(readFileSync(join(dir, 'bench/editor-compare-measured.log'), 'utf8')).toContain(
          'BENCH MODE IS STILL ON',
        ),
      5_000,
    );
  });
  it('measures nothing unless every core is at 2.0 GHz', async () => {
    clocks('3500000');
    expect(await run('measured')).toBe(1);
    expect(calls()).toEqual(['docker build', ON, 'switched on', OFF]);
  });
  it('never touches bench mode in a smoke run, and says so in the results', async () => {
    expect(await run('smoke')).toBe(0);
    expect(calls()).toEqual(['docker build', 'docker run']);
    const args = readFileSync(join(dir, 'args'), 'utf8');
    expect(args).toContain('COMPARE_MODE=smoke');
    expect(args).toMatch(/--out\ncomparison-results\/smoke-\d{8}-\d{6}\n--rounds\n1\n/);
  });
  it('switches nothing when the image doesn’t build, or the mode isn’t one', async () => {
    expect(await run('measured', { STUB_BUILD: '1' })).toBe(1);
    expect(calls()).toEqual(['docker build']);
    expect(await run('nap')).toBe(2);
  });
});
