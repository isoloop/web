// Bench mode goes off again however bench-run.sh ends. The script runs whole,
// with stand-ins for `sudo` and `docker` first on the PATH that only write down
// how they were called, so nothing on this machine is switched or started.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SCRIPT = fileURLToPath(new URL('./bench-run.sh', import.meta.url));

/**
 * Writes its call down. With STUB_WAIT, `docker run` starts a container that
 * runs on without its client, as a real one does, until it's stopped.
 */
const DOCKER = `#!/usr/bin/env bash
[ "$1" = ps ] || echo "docker $1" >> "$STUB_DIR/calls"
# A client with the lock's file open would hold the lock after the guard.
[ ! -e /proc/$$/fd/9 ] || echo "docker $1 has the lock" >> "$STUB_DIR/calls"
id() { cat "$STUB_DIR/container" 2>/dev/null; }
case "$1" in
  build)
    echo $PPID > "$STUB_DIR/guard"
    echo $$ > "$STUB_DIR/build"
    [ -z "\${STUB_IMAGE:-}" ] || exec sleep "$STUB_IMAGE"
    exit "\${STUB_BUILD:-0}" ;;
  run)
    printf '%s\\n' "$@" > "$STUB_DIR/args"
    if [ -n "\${STUB_WAIT:-}" ]; then
      echo $$ > "$STUB_DIR/runner"
      touch "$STUB_DIR/client"
      # Docker's service creates it, whatever happens to this client.
      setsid -f bash -c 'sleep "\${STUB_CREATE:-0}"; echo $$ > "$STUB_DIR/new"; mv "$STUB_DIR/new" "$STUB_DIR/container"; exec sleep "$STUB_WAIT"'
      until [ -n "$(id)" ]; do sleep 0.02; done
      while kill -0 "$(id)" 2>/dev/null; do sleep 0.05; done
      exit 137
    fi
    exit "\${STUB_EXIT:-0}" ;;
  ps) kill -0 "$(id)" 2>/dev/null && echo c0ffee; exit 0 ;;
  # Both fail when there's no container.
  stop | rm) [ -n "\${STUB_DEAF:-}" ] || kill "$(id)" 2>/dev/null ;;
esac
`;
const SUDO = `#!/usr/bin/env bash
# Root's, so the user's signals don't reach it.
trap '' HUP INT QUIT TERM PIPE USR1
echo $PPID > "$STUB_DIR/helper"
echo "sudo $*" >> "$STUB_DIR/calls"
# Like the real one, it says something: a closed log must not stop it.
echo "bench mode: $*"
if [ "$3" = on ]; then
  sleep "\${STUB_SWITCH:-0}"
  echo "switched on" >> "$STUB_DIR/calls"
else
  sleep "\${STUB_SWITCH_OFF:-0}"
  echo "switched off" >> "$STUB_DIR/calls"
fi
[ "$*" != "-n bench-mode \${STUB_REFUSE:-}" ]
`;

let dir: string;
/** What the last run's script showed. */
let shown: string;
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

/** Signals, once `when` holds: to the script's whole group, or to the script `alone`. */
interface Kill {
  signals: readonly NodeJS.Signals[];
  /** The time between two of them, µs. */
  gap?: number;
  when?: () => boolean;
  alone?: boolean;
}

/** Runs the script, kills it as told, and gives its exit code. */
async function run(
  mode: string,
  env: Record<string, string> = {},
  kill?: Kill,
): Promise<number | null> {
  shown = '';
  const child = spawn(SCRIPT, [mode, '--rounds', '1'], {
    detached: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...process.env,
      PATH: [join(dir, 'bin'), process.env['PATH']].join(delimiter),
      STUB_DIR: dir,
      BENCH_DIR: join(dir, 'bench'),
      BENCH_CPUFREQ: join(dir, 'cpu'),
      ...(kill ? { STUB_WAIT: '25' } : {}),
      ...env,
    },
  });
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    shown += text;
  });
  const ended = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (kill) {
    const when = kill.when ?? (() => existsSync(join(dir, 'container')));
    // oxlint-disable-next-line no-await-in-loop -- one look at a time
    for (let i = 0; i < 200 && !when(); i += 1) await sleep(25);
    if (child.pid === undefined) throw new Error('the script didn’t start');
    for (const signal of kill.signals) {
      try {
        process.kill(kill.alone ? child.pid : -child.pid, signal);
      } catch {
        // The one before ended it.
      }
      const from = performance.now();
      while (performance.now() - from < (kill.gap ?? 0) / 1_000);
    }
  }
  return ended;
}

const ON = 'sudo -n bench-mode on';
const OFF = 'sudo -n bench-mode off';
/** Bench mode went off, and nothing happened after that. */
const isOff = (): boolean => calls().at(-1) === 'switched off';
const lock = (): string => join(dir, 'bench/.lock');
/** Whether the guard, and any switch it left behind, are done: the lock is free. */
const isFree = (): boolean => spawnSync('flock', ['-n', lock(), 'true']).status === 0;
const log = (): string => readFileSync(join(dir, 'bench/editor-compare-measured.log'), 'utf8');
/** Whether the stand-in container still runs. */
const containerRuns = (): boolean => {
  try {
    return process.kill(Number(readFileSync(join(dir, 'container'), 'utf8')), 0);
  } catch {
    return false;
  }
};
const running = (): boolean => existsSync(join(dir, 'container'));
const turningOff = (): boolean => calls().includes(OFF);
/** The process whose id a stand-in wrote down. */
const idOf = (file: string): number => Number(readFileSync(join(dir, file), 'utf8'));
/** `ready`, and sends a signal the first time it holds: not to the script, but to `target`. */
const sends =
  (ready: () => boolean, signal: NodeJS.Signals, target: () => number) => (): boolean => {
    if (!ready()) return false;
    process.kill(target(), signal);
    return true;
  };
const creating = (): boolean => existsSync(join(dir, 'client'));
const switching = (): boolean => calls().includes(ON);

// `flock` and the clocks' files are Linux's, as the bench machine is.
describe.skipIf(process.platform !== 'linux')('bench-run.sh', { timeout: 90_000 }, () => {
  it('turns bench mode on after the image is built, and off after the run', async () => {
    // A limit may start with a zero.
    expect(await run('measured', { BENCH_LIMIT: '08h' })).toBe(0);
    expect(calls()).toEqual([
      'docker build',
      ON,
      'switched on',
      'docker run',
      'docker rm',
      OFF,
      'switched off',
    ]);
  });
  it('turns it off when the run fails, and fails too', async () => {
    expect(await run('measured', { STUB_EXIT: '9' })).toBe(9);
    expect(isOff()).toBe(true);
  });
  it('stops the container and turns it off on Ctrl+C and on a kill, before it returns', async () => {
    for (const [signal, code] of [
      ['SIGINT', 130],
      ['SIGTERM', 143],
    ] as const) {
      rmSync(join(dir, 'calls'), { force: true });
      rmSync(join(dir, 'container'), { force: true });
      // oxlint-disable-next-line no-await-in-loop -- one run at a time
      expect(await run('measured', {}, { signals: [signal] }), signal).toBe(code);
      expect(calls(), signal).toContain('docker stop');
      expect([isOff(), containerRuns()], signal).toEqual([true, false]);
      // The log goes on to the end in the terminal.
      expect(shown, signal).toContain('== bench mode off');
    }
  });
  it('does so however close together the signals come', async () => {
    const pairs = [60, 80].flatMap((gap) =>
      (['SIGTERM', 'SIGINT'] as const).map((first) => ({
        gap,
        signals: [first, 'SIGTERM'] as const,
      })),
    );
    for (const kill of pairs) {
      rmSync(join(dir, 'calls'), { force: true });
      rmSync(join(dir, 'container'), { force: true });
      // oxlint-disable-next-line no-await-in-loop -- one run at a time
      await run('measured', {}, kill);
      expect([isOff(), containerRuns(), isFree()], JSON.stringify(kill)).toEqual([
        true,
        false,
        true,
      ]);
    }
  });
  it('does so when the script is ended with no chance to do anything', async () => {
    for (const signal of ['SIGKILL', 'SIGUSR1'] as const)
      for (const [when, env] of [
        [switching, { STUB_SWITCH: '0.5' }],
        [creating, { STUB_CREATE: '0.5' }],
        [running, {}],
      ] as const) {
        for (const file of ['calls', 'container', 'client'])
          rmSync(join(dir, file), { force: true });
        // oxlint-disable-next-line no-await-in-loop -- one run at a time
        await run('measured', env, { signals: [signal], when });
        // oxlint-disable-next-line no-await-in-loop -- one run at a time
        await vi.waitFor(() => expect(isFree()).toBe(true), 10_000);
        expect([isOff(), containerRuns()], `${signal}, ${when.name}`).toEqual([true, false]);
        expect(calls().filter((c) => c.startsWith('switched'))).toEqual([
          'switched on',
          'switched off',
        ]);
      }
  });
  it('goes on after a hangup, as when an SSH session closes', async () => {
    expect(await run('measured', { STUB_WAIT: '1' }, { signals: ['SIGHUP'] })).toBe(137);
    expect(calls()).not.toContain('docker stop');
    expect(isOff()).toBe(true);
  });
  it('goes on to its own end when a signal reaches the guard itself', async () => {
    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP', 'SIGUSR1', 'SIGQUIT'] as const) {
      rmSync(join(dir, 'calls'), { force: true });
      rmSync(join(dir, 'container'), { force: true });
      const when = (): boolean => {
        if (!running()) return false;
        process.kill(Number(readFileSync(join(dir, 'guard'), 'utf8')), signal);
        return true;
      };
      // oxlint-disable-next-line no-await-in-loop -- one run at a time
      expect(await run('measured', { STUB_WAIT: '1' }, { signals: [], when }), signal).toBe(137);
      expect([isOff(), containerRuns()], signal).toEqual([true, false]);
    }
  });
  it('waits for the switch when a signal reaches the guard’s whole group', async () => {
    // As `pkill -f bench-run.sh` does: the guard's helper shell gets it too.
    for (const signal of ['SIGTERM', 'SIGHUP', 'SIGUSR1', 'SIGPIPE'] as const)
      for (const [ready, env] of [
        [switching, { STUB_SWITCH: '0.5' }],
        [turningOff, { STUB_SWITCH_OFF: '0.5' }],
      ] as const) {
        rmSync(join(dir, 'calls'), { force: true });
        const when = sends(ready, signal, () => -idOf('guard'));
        // oxlint-disable-next-line no-await-in-loop -- one run at a time
        const code = await run('measured', { STUB_WAIT: '', ...env }, { signals: [], when });
        expect(code, `${signal}, ${ready.name}`).toBe(0);
        expect(calls().filter((c) => c.startsWith('switched'))).toEqual([
          'switched on',
          'switched off',
        ]);
        expect(isOff()).toBe(true);
      }
    expect(log()).not.toContain('BENCH MODE');
  });
  it('says to check bench mode when its helper shell is ended by kill -9', async () => {
    const when = sends(switching, 'SIGKILL', () => idOf('helper'));
    expect(await run('measured', { STUB_SWITCH: '1' }, { signals: [], when })).toBe(1);
    expect(log()).toContain('CHECK BENCH MODE');
    await vi.waitFor(() => expect(calls()).toContain('switched on'), 5_000);
  });
  it('names a container that its dead client left and Docker doesn’t remove', async () => {
    const when = sends(running, 'SIGKILL', () => idOf('runner'));
    expect(await run('measured', { STUB_DEAF: '1' }, { signals: [], when })).toBe(137);
    expect(log()).toContain(`the container editor-compare-${idOf('guard')}: it may still run`);
    expect(isOff()).toBe(true);
    process.kill(idOf('container'), 'SIGKILL');
  });
  it('turns it off though Docker hangs, and says the container may still run', async () => {
    const env = { BENCH_STOP_LIMIT: '1', STUB_WAIT: '8', STUB_DEAF: '1' };
    expect(await run('measured', env, { signals: ['SIGTERM'] })).toBe(143);
    expect([isOff(), containerRuns()]).toEqual([true, true]);
    expect(log()).toContain('it may still run');
    process.kill(Number(readFileSync(join(dir, 'container'), 'utf8')), 'SIGKILL');
  });
  it('doesn’t start a container after a kill during the switch', async () => {
    await run('measured', { STUB_SWITCH: '0.5' }, { signals: ['SIGTERM'], when: switching });
    expect(calls()).toEqual(['docker build', ON, 'switched on', OFF, 'switched off']);
  });
  it('doesn’t wait for the whole run when killed before there’s a container', async () => {
    const from = Date.now();
    await run('measured', { STUB_CREATE: '1' }, { signals: ['SIGTERM'], when: creating });
    expect(Date.now() - from).toBeLessThan(10_000);
    expect([isOff(), containerRuns()]).toEqual([true, false]);
  });
  it('stops the run and turns it off when the overall limit is reached', async () => {
    const from = Date.now();
    // Counted in whole seconds: 1 can be over before there's a container.
    expect(await run('measured', { BENCH_LIMIT: '3s', STUB_WAIT: '25' })).toBe(124);
    expect(Date.now() - from).toBeLessThan(10_000);
    expect([isOff(), containerRuns()]).toEqual([true, false]);
  });
  it('has Node’s servers and clients use the same address for localhost', async () => {
    expect(await run('smoke')).toBe(0);
    const args = readFileSync(join(dir, 'args'), 'utf8');
    expect(args).toContain('-e\nNODE_OPTIONS=--dns-result-order=ipv4first\n');
  });
  it('switches nothing when the image takes longer than the limit', async () => {
    expect(await run('measured', { BENCH_LIMIT: '3s', STUB_IMAGE: '20' })).toBe(124);
    expect(calls()).toEqual(['docker build']);
    expect(log()).toContain('stopped at the limit of 3 s');
    expect(() => process.kill(idOf('build'), 0)).toThrow('ESRCH');
  });
  it('gives up on a switch that hangs, and undoes it if it comes late', async () => {
    expect(await run('measured', { BENCH_SWITCH_LIMIT: '1', STUB_SWITCH: '6' })).toBe(1);
    expect(calls()).toEqual(['docker build', ON, OFF, 'switched off']);
    expect(isFree()).toBe(false);
    await vi.waitFor(() => expect(isFree()).toBe(true), 10_000);
    expect(calls().slice(-3)).toEqual(['switched on', OFF, 'switched off']);
    expect(log()).toContain('bench mode off again, after a late on');
  });
  it('says so when a late switch can’t be undone', async () => {
    const env = { BENCH_SWITCH_LIMIT: '1', STUB_SWITCH: '6', STUB_REFUSE: 'off' };
    expect(await run('measured', env)).toBe(1);
    await vi.waitFor(() => expect(isFree()).toBe(true), 10_000);
    // Once for the `off` in its turn, and once for the one after the late `on`.
    expect(log().match(/BENCH MODE IS STILL ON/g)).toHaveLength(2);
  });
  it('gives up on an `off` that hangs, says so, and keeps the lock until it’s done', async () => {
    expect(await run('measured', { BENCH_SWITCH_LIMIT: '1', STUB_SWITCH_OFF: '6' })).toBe(1);
    expect(log()).toContain('BENCH MODE IS STILL ON');
    expect(isFree()).toBe(false);
    await vi.waitFor(() => expect(isFree()).toBe(true), 10_000);
  });
  it('removes the browser profiles a run that was cut short left', async () => {
    const results = join(dirname(SCRIPT), '../comparison-results');
    let left = '';
    const when = (): boolean => {
      if (!running()) return false;
      const out = /comparison-results\/(measured-\S+)/.exec(log())?.[1] ?? '';
      left = join(results, out, 'editor-compare-test');
      mkdirSync(left, { recursive: true });
      return true;
    };
    await run('measured', {}, { signals: ['SIGTERM'], when });
    expect(existsSync(dirname(left))).toBe(true);
    expect(existsSync(left)).toBe(false);
    rmSync(dirname(left), { recursive: true });
  });
  it('leaves everything alone when another bench run holds the lock', async () => {
    mkdirSync(join(dir, 'bench'));
    const holder = spawn('flock', [lock(), 'sh', '-c', `touch '${dir}/held'; exec sleep 20`]);
    try {
      await vi.waitFor(() => expect(existsSync(join(dir, 'held'))).toBe(true), 5_000);
      expect(await run('measured')).toBe(1);
      expect(calls()).toEqual([]);
    } finally {
      holder.kill();
    }
  });
  it('says so when the lock can’t be written', async () => {
    mkdirSync(lock(), { recursive: true });
    expect(await run('measured')).toBe(1);
    expect(log()).toContain("can't write");
    expect(log()).not.toContain('another bench run');
  });
  it('turns it off when the switch itself fails halfway', async () => {
    expect(await run('measured', { STUB_REFUSE: 'on' })).toBe(1);
    expect(calls()).toEqual(['docker build', ON, 'switched on', OFF, 'switched off']);
  });
  it('fails when bench mode doesn’t go off', async () => {
    expect(await run('measured', { STUB_REFUSE: 'off' })).toBe(1);
    expect(log()).toContain('BENCH MODE IS STILL ON');
  });
  it('measures nothing unless every core is at 2.0 GHz', async () => {
    clocks('3500000');
    expect(await run('measured')).toBe(1);
    expect(calls()).toEqual(['docker build', ON, 'switched on', OFF, 'switched off']);
  });
  it('never touches bench mode in a smoke run, and says so in the results', async () => {
    expect(await run('smoke')).toBe(0);
    expect(calls()).toEqual(['docker build', 'docker run', 'docker rm']);
    const args = readFileSync(join(dir, 'args'), 'utf8');
    expect(args).toContain('COMPARE_MODE=smoke');
    expect(args).toMatch(/--out\ncomparison-results\/smoke-\d{8}-\d{6}\n--rounds\n1\n/);
  });
  it('switches nothing when the image doesn’t build, or the mode isn’t one', async () => {
    expect(await run('measured', { STUB_BUILD: '1' })).toBe(1);
    expect(calls()).toEqual(['docker build']);
    expect(await run('nap')).toBe(2);
    expect(await run('smoke', { BENCH_LIMIT: 'soon' })).toBe(2);
  });
});
