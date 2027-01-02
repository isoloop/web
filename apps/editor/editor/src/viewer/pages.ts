// The viewer's pages (decision 11): the lines it shows, asked of the engine
// with `request` on `results.page` as the view moves, in blocks of
// BLOCK_LINES lines, never the whole file. A few blocks are kept around the
// view; the rest are dropped as it moves on.
//
// A reply can hold fewer lines than asked: the engine cuts a page short at
// its character cap (a page stays under 256 KiB), and during a parse, or
// while it reads again after a restart, it has only the lines parsed so far.
// The rest of the block is asked for again: at once for a page cut short,
// after RETRY_MS for lines not there yet. A request that fails, a timeout
// included, is tried again after RETRY_MS, then twice as long after each
// failure in a row, up to MAX_RETRY_MS, and after RETRY_MS again once a
// reply comes. A reply that says the output can't be paged (`unavailable`,
// decision 79) stops the asking until the next `reset`, or, for an aggregate
// the parse stopped in the middle of, until the parse goes on (`resume`).
import type { PageReply, Progress } from 'editor-contracts';
import { busSize } from './size.ts';

export type { PageReply };
/** What the viewer asks for: the input's or the output's lines from `from`. */
export type PageAsk = { of: PageReply['of']; from: number; count: number };
/** Asks the engine for a page; rejects when no reply comes. */
export type RequestPage = (ask: PageAsk) => Promise<PageReply>;

/** Lines in a block, the most one request asks for. */
export const BLOCK_LINES = 200;
/** Blocks kept: the view's, and the nearest others. */
export const KEEP_BLOCKS = 64;
/** Requests waiting for a reply at once, at most. */
export const IN_FLIGHT = 2;
/** How long a request waits for its reply. */
export const PAGE_TIMEOUT_MS = 5_000;
/** How long a block waits before it asks again for lines that weren't there, or after a first failed request. */
export const RETRY_MS = 250;
/** The longest wait after failed requests in a row. */
export const MAX_RETRY_MS = 8_000;

/** A line as the viewer shows it. */
export interface ShownLine {
  text: string;
  /** The engine cut the line to its page's character cap. */
  cut: boolean;
}

/** What the viewer's requests have been like, for the E2E and the metrics. */
export interface PageReads {
  /** Replies received. */
  replies: number;
  /** Requests that failed, a timeout included. */
  failed: number;
  /** The largest reply, as the bus counts it. */
  maxBytes: number;
  /** The most lines one request asked for. */
  maxCount: number;
}

interface Block {
  lines: string[];
  cut: Set<number>;
  /** Not asked again before this time (`now()`), after lines that weren't there or a failure. */
  notBefore: number;
}

export interface Pages {
  /**
   * Says which lines the view needs, `[first, end)` of `total`, and asks for
   * the ones missing. Call it again when the view or the total moves.
   */
  show(first: number, end: number, total: number): void;
  /** A line, if its page has come. */
  line(index: number): ShownLine | undefined;
  /**
   * Drops every page and the view, for a file that may have changed; replies
   * on the way are ignored. Nothing is asked until the next `show`.
   */
  reset(): void;
  /**
   * Drops every page but keeps the view, and asks for its lines again: for
   * lines that may have changed in place, as an aggregate's counts do while
   * its output is made. Replies on the way are ignored.
   */
  refresh(): void;
  /**
   * Asks for the view's lines again and keeps every page until a reply has
   * some: for a plain query's lines once its output is whole. An engine that
   * crashes before it answers leaves the lines that had come. The first reply
   * with lines drops all the earlier ones as it puts its own in, so the pages
   * never hold lines from before and after it. {@link hold} ends the asking.
   */
  renew(): void;
  /**
   * The parse stopped, so lines asked for again ({@link renew}) may never
   * come. Until `resume`, only the view's blocks with lines missing are asked
   * for, each from its first line, and a reply with lines still replaces the
   * earlier ones.
   */
  hold(): void;
  /**
   * Asks for the first line, whatever the view, so a reply's `unavailable`
   * comes: for an output whose records say it has no lines, which may be
   * because the engine dropped it over the memory cap, and for one whose
   * parse stopped. A reply with no lines and no code sets {@link empty}. It
   * waits for a free slot, and asks again after a failure; the pages that
   * have come stay.
   */
  probe(): void;
  /**
   * The parse goes on after a stop, as when its engine restarted: an
   * aggregate that was incomplete is being made again, so its lines are asked
   * for again. Any other output's pages, and one over the memory cap, stay
   * as they are, and what {@link hold} ended goes on. Replies on the way are
   * ignored: one from before the restart could still say the aggregate is
   * incomplete.
   */
  resume(): void;
  /**
   * Whether the engine is down for good (`engine_down`, decision 78): nothing
   * is asked of it, the lines that have come stay, and `unanswered` is false,
   * since it won't answer. If an engine comes back after all, the view's
   * missing lines, and a probe still wanted, are asked for again at once.
   */
  setDown(on: boolean): void;
  /** What {@link setDown} last said. */
  readonly down: boolean;
  /** Stops asking; replies on the way are ignored. */
  stop(): void;
  readonly reads: Readonly<PageReads>;
  /**
   * The view has lines missing, and a request for lines has failed since the
   * last reply: the engine isn't answering. False while every line in view is
   * there, whatever became of a request for others (isoloop/web#551), and once
   * the bus {@link refused} one: no lines will show then.
   */
  readonly unanswered: boolean;
  /**
   * The bus refused a request with `bus_unavailable`, as it does every one
   * once it's down for good (isoloop/web#547). Until a reply comes.
   */
  readonly refused: boolean;
  /** Why the lines can't be paged, from a reply, until the next `reset` or `resume`. */
  readonly unavailable: PageReply['unavailable'];
  /** A line has come since the last `reset` or `refresh`. */
  readonly loaded: boolean;
  /**
   * The last `probe`'s reply had no lines and no `unavailable`: the engine has
   * no output, as one that restarted and stopped before its first slice.
   * Until the next `probe`, `reset`, `refresh` or `resume`.
   */
  readonly empty: boolean;
}

export interface PagesOptions {
  of: PageAsk['of'];
  request: RequestPage;
  /** Called after new lines came in, so the view draws them. */
  onChange: () => void;
  /** The clock, for tests. */
  now?: () => number;
  /** Runs `fn` after `ms`, for tests. */
  later?: (fn: () => void, ms: number) => void;
}

/**
 * Tells the pages whether the engine is down for good, from the newest
 * record. No record, as for a moment after a bus crash, says nothing of it.
 */
export function hearDown(pages: Pick<Pages, 'setDown'>, progress: Progress | undefined): void {
  if (progress) pages.setDown(progress.blocked === 'engine_down');
}

/** Whether a request failed with the bus's `bus_unavailable`, by its code: messages can change. */
const isRefusal = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'bus_unavailable';

const blockOf = (index: number): number => Math.floor(index / BLOCK_LINES);

export function createPages(options: PagesOptions): Pages {
  const { of, request, onChange } = options;
  const now = options.now ?? (() => performance.now());
  const later = options.later ?? ((fn, ms) => void setTimeout(fn, ms));
  const blocks = new Map<number, Block>();
  /** Blocks with a request on the way. */
  const asking = new Set<number>();
  const reads: PageReads = { replies: 0, failed: 0, maxBytes: 0, maxCount: 0 };
  let view = { first: 0, end: 0, total: 0 };
  /** Bumped by `reset`, `refresh`, `renew` and `resume`, so replies to an earlier generation are dropped. */
  let generation = 0;
  let stopped = false;
  /** The engine is down for good: nothing is asked. */
  let down = false;
  /** When the soonest wake-up already set fires (`now()` time), or Infinity for none. */
  let wakeAt = Infinity;
  /** Requests on the way, of any generation: a reset doesn't free their slots. */
  let outstanding = 0;
  /** Failed requests since the last reply. */
  let failures = 0;
  /** The bus refused a request, and no reply has come since. */
  let refused = false;
  /** A reply said the lines can't be paged: nothing more is asked until a reset. */
  let unavailable: PageReply['unavailable'];
  /** The probe wanted now, waiting for a slot, its reply or a retry; a new object for each. */
  let probing: { waiting: boolean; failures: number } | undefined;
  /** The last probe's reply had no lines and no code. */
  let empty = false;
  /** Every page is from before the last `renew`; `held` once the parse stopped (`hold`). */
  let renewing: 'asking' | 'held' | undefined;

  /** The next request the view needs, nearest its top first, or none. */
  const nextAsk = (): { block: number; ask: PageAsk } | { wait: number } | undefined => {
    if (view.end <= view.first || unavailable !== undefined) return undefined;
    let wait: number | undefined;
    for (let b = blockOf(view.first); b <= blockOf(view.end - 1); b += 1) {
      if (asking.has(b)) continue;
      const start = b * BLOCK_LINES;
      const stop = Math.min(start + BLOCK_LINES, view.total);
      const have = blocks.get(b);
      const loaded = start + (have?.lines.length ?? 0);
      if (loaded >= stop && renewing !== 'asking') continue;
      // A reply that replaces the pages starts at a block's first line.
      const from = renewing === undefined ? loaded : start;
      if (from >= stop) continue;
      const due = have?.notBefore ?? 0;
      if (due > now()) {
        wait = Math.min(wait ?? Infinity, due - now());
        continue;
      }
      return { block: b, ask: { of, from, count: stop - from } };
    }
    return wait === undefined ? undefined : { wait };
  };

  /** A line in view hasn't come. */
  const missing = (): boolean => {
    if (view.end <= view.first) return false;
    for (let b = blockOf(view.first); b <= blockOf(view.end - 1); b += 1) {
      const start = b * BLOCK_LINES;
      const loaded = start + (blocks.get(b)?.lines.length ?? 0);
      if (loaded < Math.min(start + BLOCK_LINES, view.end)) return true;
    }
    return false;
  };
  const unanswered = (): boolean => failures > 0 && !refused && missing();

  /** Notes whether the bus refused the last request, and redraws on a change. */
  const setRefused = (on: boolean): void => {
    if (on === refused) return;
    refused = on;
    onChange();
  };

  /** Keeps the blocks nearest the view, dropping the farthest past KEEP_BLOCKS. */
  const trim = (): void => {
    if (blocks.size <= KEEP_BLOCKS) return;
    const mid = blockOf(Math.floor((view.first + view.end) / 2));
    const far = [...blocks.keys()].toSorted((a, b) => Math.abs(b - mid) - Math.abs(a - mid));
    for (const b of far.slice(0, blocks.size - KEEP_BLOCKS)) blocks.delete(b);
  };

  const received = (b: number, ask: PageAsk, reply: PageReply): void => {
    reads.replies += 1;
    reads.maxBytes = Math.max(reads.maxBytes, busSize(reply));
    if (reply.unavailable !== undefined) {
      unavailable = reply.unavailable;
      onChange();
      return;
    }
    if (renewing !== undefined && reply.from === b * BLOCK_LINES && reply.lines.length > 0) {
      renewing = undefined;
      blocks.clear();
    }
    const block = blocks.get(b) ?? { lines: [], cut: new Set<number>(), notBefore: 0 };
    // Only lines that carry on from what the block has: a reply for an
    // earlier ask of the same block may arrive late.
    if (reply.from === b * BLOCK_LINES + block.lines.length && reply.lines.length > 0) {
      const base = block.lines.length;
      block.lines.push(...reply.lines.slice(0, BLOCK_LINES - base));
      for (const i of reply.cut) block.cut.add(base + i);
      blocks.set(b, block);
      trim();
      onChange();
    }
    // Fewer lines than asked with none cut for size: the rest aren't parsed
    // yet, or the output isn't there (`unavailable`). Ask again later.
    if (reply.lines.length < ask.count && reply.from + reply.lines.length >= reply.total) {
      block.notBefore = now() + RETRY_MS;
      blocks.set(b, block);
    }
  };

  /** Sends the wanted probe, once a slot is free. */
  const sendProbe = (): void => {
    const mine = probing;
    if (mine === undefined || !mine.waiting || outstanding >= IN_FLIGHT) return;
    mine.waiting = false;
    outstanding += 1;
    request({ of, from: 0, count: 1 }).then(
      (reply) => {
        outstanding -= 1;
        if (stopped) return;
        setRefused(false);
        if (probing === mine) {
          probing = undefined;
          if (reply.unavailable !== undefined) {
            unavailable = reply.unavailable;
            onChange();
          } else if (reply.lines.length === 0) {
            empty = true;
            onChange();
          }
        }
        pump();
      },
      (e: unknown) => {
        outstanding -= 1;
        if (stopped) return;
        if (isRefusal(e)) setRefused(true);
        if (probing === mine) {
          mine.failures += 1;
          later(
            () => {
              mine.waiting = true;
              pump();
            },
            Math.min(RETRY_MS * 2 ** (mine.failures - 1), MAX_RETRY_MS),
          );
        }
        pump();
      },
    );
  };

  const refresh = (): void => {
    generation += 1;
    failures = 0;
    empty = false;
    renewing = undefined;
    blocks.clear();
    asking.clear();
    pump();
  };

  /** Asks for the view's lines again, over the ones that have come. */
  const askAgain = (): void => {
    renewing = 'asking';
    for (const block of blocks.values()) block.notBefore = 0;
  };

  const pump = (): void => {
    if (stopped || down) return;
    sendProbe();
    while (outstanding < IN_FLIGHT) {
      const next = nextAsk();
      if (!next) return;
      if ('wait' in next) {
        // A wake-up sooner than the one set gets its own timer: a long
        // back-off never holds up a block that waits less.
        const at = now() + next.wait;
        if (at < wakeAt) {
          wakeAt = at;
          later(() => {
            if (wakeAt === at) wakeAt = Infinity;
            pump();
          }, next.wait);
        }
        return;
      }
      const { block, ask } = next;
      const asked = generation;
      asking.add(block);
      outstanding += 1;
      reads.maxCount = Math.max(reads.maxCount, ask.count);
      request(ask).then(
        (reply) => {
          outstanding -= 1;
          if (stopped) return;
          setRefused(false);
          if (asked !== generation) return pump();
          asking.delete(block);
          const wasFailing = failures > 0;
          failures = 0;
          received(block, ask, reply);
          if (wasFailing) onChange();
          pump();
        },
        (e: unknown) => {
          outstanding -= 1;
          if (stopped) return;
          if (isRefusal(e)) setRefused(true);
          if (asked !== generation) return pump();
          asking.delete(block);
          reads.failed += 1;
          // An engine that's down won't answer: a request it left waiting says nothing new.
          if (!down) failures += 1;
          const have = blocks.get(block) ?? { lines: [], cut: new Set<number>(), notBefore: 0 };
          have.notBefore =
            now() + Math.min(RETRY_MS * 2 ** Math.max(0, failures - 1), MAX_RETRY_MS);
          blocks.set(block, have);
          if (failures === 1) onChange();
          pump();
        },
      );
    }
  };

  return {
    show(first, end, total) {
      const said = unanswered();
      view = { first: Math.max(0, first), end: Math.min(end, total), total };
      if (unanswered() !== said) onChange();
      pump();
    },
    line(index) {
      const block = blocks.get(blockOf(index));
      const text = block?.lines[index % BLOCK_LINES];
      return text === undefined
        ? undefined
        : { text, cut: block?.cut.has(index % BLOCK_LINES) === true };
    },
    reset() {
      generation += 1;
      failures = 0;
      blocks.clear();
      asking.clear();
      unavailable = undefined;
      empty = false;
      renewing = undefined;
      probing = undefined;
      // The old view is another file's: nothing is asked until `show` gives the new one.
      view = { first: 0, end: 0, total: 0 };
    },
    probe() {
      if (stopped || unavailable !== undefined) return;
      empty = false;
      probing = { waiting: true, failures: 0 };
      pump();
    },
    resume() {
      probing = undefined;
      empty = false;
      if (unavailable === 'incomplete_aggregate') {
        unavailable = undefined;
        refresh();
        return;
      }
      generation += 1;
      asking.clear();
      if (renewing === 'held') askAgain();
      pump();
    },
    refresh,
    renew() {
      generation += 1;
      failures = 0;
      asking.clear();
      askAgain();
      pump();
    },
    hold() {
      if (renewing === 'asking') renewing = 'held';
    },
    setDown(on) {
      if (on === down) return;
      down = on;
      failures = 0;
      for (const block of blocks.values()) block.notBefore = 0;
      onChange();
      pump();
    },
    get down() {
      return down;
    },
    stop() {
      stopped = true;
      generation += 1;
    },
    reads,
    get unanswered() {
      return unanswered();
    },
    get refused() {
      return refused;
    },
    get unavailable() {
      return unavailable;
    },
    get loaded() {
      for (const block of blocks.values()) if (block.lines.length > 0) return true;
      return false;
    },
    get empty() {
      return empty;
    },
  };
}
