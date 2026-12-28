// The checkpoint, beyond what the conformance suite asks of every engine:
// where each one falls, and how the TypeScript engine reports a resume.
/* oxlint-disable eslint/no-await-in-loop -- engine calls are one at a time */
import { describe, expect, it, vi } from 'vitest';
import type { Checkpoint, Engine, ParseStep } from '../contract/engine.ts';
import { FIXTURES, generate } from '../contract/fixtures/generate.ts';
import { createTsEngine } from './ts-engine.ts';

const fixture = FIXTURES.find((f) => f.name === '1mb');
if (!fixture) throw new Error('no 1mb fixture');
const bytes = generate(fixture);
const file = { id: '1mb', name: '1mb.ndjson', blob: new Blob([bytes]) };

/** Lines in the first `offset` bytes, counted from the bytes themselves. */
const linesBefore = (offset: number): number => {
  let lines = 0;
  for (let i = 0; i < offset; i += 1) if (bytes[i] === 0x0a) lines += 1;
  return offset === bytes.length && bytes.at(-1) !== 0x0a ? lines + 1 : lines;
};

async function steps(engine: Engine, until?: (step: ParseStep) => boolean): Promise<ParseStep[]> {
  const all: ParseStep[] = [];
  for (;;) {
    const step = await engine.parse({ sliceMs: 1 });
    all.push(step);
    if (step.done || until?.(step)) return all;
  }
}

/** The file's start, a line's end or the file's end, with the lines before it. */
function expectPosition({ offset, line, stats }: Checkpoint): void {
  expect(offset === 0 || offset === bytes.length || bytes[offset - 1] === 0x0a).toBe(true);
  expect(line).toBe(linesBefore(offset));
  expect(stats.records + stats.errors + stats.blank).toBe(line);
}

describe('the checkpoint', () => {
  it('falls just after a line end, with the lines before it, at every step', async () => {
    const engine = createTsEngine();
    await engine.open(file);
    const all = await steps(engine);
    expect(all.length).toBeGreaterThan(10);
    let last = 0;
    for (const { checkpoint } of all) {
      expectPosition(checkpoint);
      expect(checkpoint.offset).toBeGreaterThanOrEqual(last);
      last = checkpoint.offset;
    }
  });

  it('is at the file’s start when a slice ends before the first line', async () => {
    const engine = createTsEngine();
    await engine.open(file);
    // Each look at the clock is 1 ms after the last, so the slice has ended
    // before the engine starts on anything.
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1));
    let first: ParseStep;
    try {
      first = await engine.parse({ sliceMs: 1 });
    } finally {
      clock.mockRestore();
    }
    expect(first.done).toBe(false);
    expect(first.checkpoint).toMatchObject({ offset: 0, line: 0, stats: { records: 0 } });
    expectPosition(first.checkpoint);

    const done = (await steps(engine)).at(-1) ?? expect.fail('no step');

    const second = createTsEngine();
    await second.open(file, first.checkpoint);
    const last = (await steps(second)).at(-1) ?? expect.fail('no step');
    expect(last.stats).toEqual(done.stats);
    expect(last.checkpoint).toEqual(done.checkpoint);
  });

  it('stays at the one resumed from while the engine reads again, then moves on', async () => {
    const first = createTsEngine();
    await first.open(file);
    const before = await steps(first, (s) => s.checkpoint.offset > bytes.length / 2);
    const from: Checkpoint = before.at(-1)?.checkpoint ?? expect.fail('no step');

    const second = createTsEngine();
    await second.open(file, from);
    const after = await steps(second);
    const below = after.filter((s) => s.progress.reparsedBytes < from.offset);
    expect(below.length).toBeGreaterThan(1);
    for (const step of below) {
      expect(step.checkpoint).toEqual(from);
      expect(step.stats).toEqual(from.stats);
      expect(step.progress).toMatchObject({ bytes: from.offset, lines: from.line });
      expect(step.errors).toEqual([]);
    }
    // reparsedBytes climbs to the checkpoint and stops there.
    const reparsed = after.map((s) => s.progress.reparsedBytes);
    expect(reparsed).toEqual(reparsed.toSorted((a, b) => a - b));
    expect(reparsed.at(-1)).toBe(from.offset);
    expect(after.at(-1)?.checkpoint.offset).toBe(bytes.length);
  });

  it('resumes from the last checkpoint with nothing left to count', async () => {
    const first = createTsEngine();
    await first.open(file);
    const done = (await steps(first)).at(-1) ?? expect.fail('no step');

    const second = createTsEngine();
    await second.open(file, done.checkpoint);
    const last = (await steps(second)).at(-1) ?? expect.fail('no step');
    expect(last.stats).toEqual(done.stats);
    expect(last.checkpoint).toEqual(done.checkpoint);
    expect(last.progress.reparsedBytes).toBe(bytes.length);
  });

  it('starts reparsedBytes at 0 on each open', async () => {
    const engine = createTsEngine();
    await engine.open(file);
    const half = (await steps(engine, (s) => s.checkpoint.offset > 1000)).at(-1);
    await engine.open(file, half?.checkpoint);
    await engine.open(file);
    const step = await engine.parse({ sliceMs: 1 });
    expect(step.progress.reparsedBytes).toBe(0);
  });
});
