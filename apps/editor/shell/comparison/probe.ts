// What the comparison measures inside the page: one init script, the same in
// all three builds. It reads the page's own `data-` attributes (decision 99)
// from mutation observers, keeps everything in memory, and hands it over once,
// at the end (`snapshot`): nothing outside the page polls it during a parse.
//
// Times are `performance.now()` ms on the page's clock. The parse clock starts
// at the file input's `change` event, so it includes the hand-off of the file,
// unlike the strip's "Parse time", which starts at the first progress record.
//
// A change on the page has two times, in every build by the same code: when the
// page's DOM changed, and when the browser paints it (`onPaint`).
//
// Playwright sends `installProbe` to the page as text, so everything it uses
// is inside it.

/** What a pass asks of the probe. */
export interface ArmOptions {
  /** Record keys and the query text they change. */
  typing?: boolean;
  /** Scroll the input viewer, and jump to pages it hasn't read, until the parse ends. */
  scroll?: ScrollOptions;
  /** Read this topic's totals from the inspection feed, which only the comparison's own build opens. */
  feed?: string;
  /** Press the engine's Crash once this share of the file is parsed (0 to 1). */
  crashAt?: number;
}

export interface ScrollOptions {
  /** Speed of the continuous scroll, CSS px a second. */
  pxPerSec: number;
  /** How long each stretch of continuous scrolling lasts, ms. */
  scrollMs: number;
  /** Jumps after each stretch, and the time between two of them, ms. */
  jumps: number;
  jumpMs: number;
}

/**
 * The bus's own running totals for the topic the two readers read, from one
 * `metrics` message of the inspection feed (about one a second).
 */
export interface FeedSample {
  at: number;
  /** The topic's next offset: how many records it has had. */
  head: number;
  /** The watches on it, and the values sent to them. */
  watches?: number;
  watchValues?: number;
  /** For each plain subscription, how many records it's behind. */
  lags: number[];
}

/** One progress record as the page showed it. */
export interface Seen {
  at: number;
  bytes: number;
  /** The strip's "Parsed again". */
  again: number;
}

/** One change on the page. */
export interface Change {
  /** When the page's DOM had it. */
  changed?: number;
  /** When the browser was about to paint it: at the end of that frame's scripts and layout. */
  painted?: number;
}

/** Changed once every row in view had its text; never, when they never did. */
export interface Jump extends Change {
  /** When the jump was due: a late timer counts against the page. */
  due: number;
  /** Page replies that came in between; 0 means the rows were kept from before. */
  replies: number;
}

/** A press on the page, and what the file controls said after. */
export interface FileAction {
  label: string;
  start: number;
  end?: number;
  message?: string;
}

export interface Snapshot {
  now: number;
  /** The file input's `change`. */
  opened?: number;
  size?: number;
  /** The first progress record that names the file. */
  firstProgress?: number;
  /** The first output row with its text. */
  firstOutputRow?: Change;
  /** The page shows the whole file parsed. */
  parsed?: number;
  /** The strip's own "Parse time" at the end, ms. */
  stripParseMs?: number;
  progress: Seen[];
  frames: number[];
  /** Key presses in the query box, as the page heard them, and the change of the text each one makes. */
  keys: (Change & {
    stamp: number;
    heard: number;
    /** When the browser was about to paint the first frame after the key, whatever is in it. */
    frame?: number;
  })[];
  /** Stretches of continuous scrolling, from and to. */
  scrolls: [number, number][];
  jumps: Jump[];
  /** When Crash was pressed, and the bytes the page showed parsed then. */
  crash?: { at: number; bytes: number };
  /** Each time the status bar's count of engine restarts went up. */
  restarts: number[];
  actions: FileAction[];
  feed: FeedSample[];
  statsShown?: number;
  records?: number;
  /** What the page says when its engine is down for good, or its parse was refused or gave up. */
  stop?: string;
  /** What makes the page's figures unfit to use, each once. */
  problems: string[];
}

export interface ProbeApi {
  arm(options: ArmOptions): void;
  /** Settles when the parse ends or can't. */
  ended: Promise<void>;
  /** Settles at the feed's first totals: they start a second after somebody listens. */
  sampled: Promise<void>;
  /** Settles at the feed's first totals sampled a while after the parse ended. */
  settled: Promise<void>;
  /** Settles when the file controls' next action does. */
  action(label: string): Promise<void>;
  now(): number;
  snapshot(): Snapshot;
}

declare global {
  interface Window {
    compareProbe: ProbeApi;
  }
}

/* oxlint-disable unicorn/consistent-function-scoping -- installProbe() is sent to the page whole */
export function installProbe(): void {
  const s: Snapshot = {
    now: 0,
    progress: [],
    frames: [],
    keys: [],
    scrolls: [],
    jumps: [],
    restarts: [],
    actions: [],
    feed: [],
    problems: [],
  };
  let end = (): void => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  let sample = (): void => {};
  const sampled = new Promise<void>((resolve) => {
    sample = resolve;
  });
  let settle = (): void => {};
  const settled = new Promise<void>((resolve) => {
    settle = resolve;
  });
  const problem = (text: string): void => {
    if (!s.problems.includes(text)) s.problems.push(text);
  };
  const num = (el: Element | null | undefined, name: string): number | undefined => {
    const v = el?.getAttribute(name);
    return v === null || v === undefined || v === '' ? undefined : Number(v);
  };

  /**
   * Calls `done` when the browser is about to paint the page as it is now. A
   * new `ResizeObserver` always gives its first size after the frame's
   * scripts and layout, before the paint: in this frame for a change made by
   * one of its callbacks, and in the next for one made before it. An
   * animation frame asked for from inside a frame would be the one after.
   * @param el A box in view that stays on the page.
   */
  const onPaint = (el: Element, done: (at: number) => void): void => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      done(performance.now());
    });
    observer.observe(el);
  };
  /** Stamps a change just seen in `el`, now and when it's painted. */
  const stamp = (el: Element, changes: readonly Change[]): void => {
    const changed = performance.now();
    for (const c of changes) c.changed = changed;
    onPaint(el, (at) => {
      for (const c of changes) c.painted = at;
    });
  };

  const frame = (): void => {
    s.frames.push(performance.now());
    requestAnimationFrame(frame);
  };

  window.addEventListener(
    'change',
    (e) => {
      const t = e.composedPath()[0];
      if (t instanceof HTMLInputElement && t.type === 'file') s.opened ??= performance.now();
    },
    true,
  );

  /** The editor's root: its open shadow root as an isolate, the surface itself on the main thread. */
  const editorRoot = (): ParentNode => {
    const surface = document.querySelector('[data-surface="editor"]');
    if (!surface) throw new Error('no editor surface');
    for (const el of [surface, ...surface.querySelectorAll('*')]) {
      if (el.shadowRoot?.querySelector('[data-part="editor"]')) return el.shadowRoot;
    }
    return surface;
  };
  const need = (root: ParentNode, selector: string): Element => {
    const el = root.querySelector(selector);
    if (!el) throw new Error(`the page has no ${selector}`);
    return el;
  };

  const watchStrip = (options: ArmOptions): void => {
    const strip = need(document, 'aside.metrics-strip');
    const parsed = need(strip, '[data-metric="parsed"]');
    const again = need(strip, '[data-metric="parsed-again"]');
    const crash = document.querySelector<HTMLButtonElement>(
      '[data-controls="engine"] button[name="crash"]',
    );
    const read = (): void => {
      if (s.opened === undefined || s.parsed !== undefined) return;
      const bytes = num(parsed, 'data-value');
      const size = num(parsed, 'data-size');
      if (bytes === undefined || size === undefined) return;
      const at = performance.now();
      const seen = { at, bytes, again: num(again, 'data-value') ?? 0 };
      const last = s.progress.at(-1);
      if (last?.bytes === seen.bytes && last.again === seen.again) return;
      s.firstProgress ??= at;
      s.size = size;
      s.progress.push(seen);
      if (bytes >= size) {
        s.parsed = at;
        end();
      } else if (
        options.crashAt !== undefined &&
        s.crash === undefined &&
        bytes >= size * options.crashAt
      ) {
        s.crash = { at, bytes };
        if (!crash || crash.disabled) problem('the crash control was off');
        crash?.click();
      }
    };
    new MutationObserver(read).observe(strip, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-value', 'data-size'],
    });
  };

  const watchStatus = (root: ParentNode): void => {
    const status = need(document, '.status-bar');
    let restarts = num(status.querySelector('[data-restarts]'), 'data-restarts') ?? 0;
    const read = (): void => {
      const now = num(status.querySelector('[data-restarts]'), 'data-restarts') ?? 0;
      if (now > restarts) s.restarts.push(performance.now());
      restarts = now;
      const degraded = status.querySelector('[data-degraded]')?.getAttribute('data-degraded');
      if (degraded) problem(`the bus kept its topics in memory: ${degraded}`);
      const failure = status.querySelector('[data-failure]');
      if (failure) {
        s.stop = failure.textContent;
        end();
      }
    };
    read();
    new MutationObserver(read).observe(status, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-restarts'],
    });
    const blocked = need(root, 'output[data-engine]');
    new MutationObserver(() => {
      const code = blocked.getAttribute('data-blocked');
      if (!code) return;
      s.stop ??= `the parse was blocked: ${code}`;
      end();
    }).observe(blocked, { attributes: true, attributeFilter: ['data-blocked'] });
    const query = need(root, '[data-query]');
    new MutationObserver(() => problem('a plan was published')).observe(query, {
      attributes: true,
      attributeFilter: ['data-plan'],
    });
  };

  const watchOutput = (root: ParentNode): void => {
    const viewer = need(root, '[data-viewer="output"]');
    const observer = new MutationObserver(() => {
      if (s.opened === undefined) return;
      const row = viewer.querySelector('.viewer-row[data-line]:not([data-pending]) .viewer-text');
      if (!row?.textContent) return;
      s.firstOutputRow = {};
      stamp(viewer, [s.firstOutputRow]);
      observer.disconnect();
    });
    observer.observe(viewer, { subtree: true, childList: true, characterData: true });
  };

  const watchTyping = (root: ParentNode): void => {
    const query = need(root, '[data-query]');
    const input = need(query, 'input');
    /** Keys whose text hasn't shown yet, with the box's text after each. */
    let pending: { key: Snapshot['keys'][number]; text: string }[] = [];
    let last: Snapshot['keys'][number] | undefined;
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.composedPath()[0] !== input) return;
        last = { stamp: e.timeStamp, heard: performance.now() };
        s.keys.push(last);
      },
      true,
    );
    window.addEventListener(
      'input',
      (e) => {
        if (e.composedPath()[0] !== input || !(input instanceof HTMLInputElement) || !last) return;
        const key = last;
        pending.push({ key, text: input.value });
        onPaint(query, (at) => {
          key.frame = at;
        });
      },
      true,
    );
    // The query's error repeats the text with the problem marked, so each key
    // changes it, through the thread the editor runs on.
    new MutationObserver(() => {
      const el = query.querySelector('.query-text');
      if (!el) return;
      const text = el.textContent;
      // A problem at the very end is marked with a space of its own.
      const shown = el.querySelector('.query-mark[data-at-end]') ? text.slice(0, -1) : text;
      const i = pending.findIndex((p) => p.text === shown);
      if (i === -1) return;
      // A redraw that skipped some keys' texts shows them all.
      const done = pending.slice(0, i + 1);
      pending = pending.slice(i + 1);
      stamp(
        query,
        done.map(({ key }) => key),
      );
    }).observe(query, { subtree: true, childList: true, characterData: true });
  };

  const scrollInput = (root: ParentNode, o: ScrollOptions): void => {
    const viewer = need(root, '[data-viewer="input"]');
    const port = (): Element => need(viewer, '.viewer-port');
    const parsedPx = (): number => num(viewer, 'data-parsed-px') ?? 0;
    const replies = (): number => num(viewer, 'data-page-replies') ?? 0;
    const viewPx = 600;
    // Fixed steps through the parsed part, so each build jumps to the same shares of it.
    let step = 0;
    const share = (): number => {
      step += 1;
      return (step * 0.618_033_988_75) % 1;
    };
    const over = (): boolean =>
      s.parsed !== undefined || s.stop !== undefined || s.problems.length > 0;
    // The place as the browser took it: Firefox rounds one past a million px to an eighth of a px.
    const full = (): boolean =>
      num(viewer, 'data-scroll-top') === port().scrollTop &&
      viewer.querySelector('.viewer-row[data-line]') !== null &&
      viewer.querySelector('.viewer-row[data-pending], .viewer-row[data-unparsed]') === null;

    const jump = (left: number, due: number): void => {
      if (over()) return;
      const room = parsedPx() - viewPx;
      if (left === 0 || room < viewPx) {
        glide();
        return;
      }
      const j: Jump = { due, replies: 0 };
      const before = replies();
      const top = Math.floor(share() * room);
      const next = (): void => {
        const at = Math.max(due + o.jumpMs, performance.now());
        setTimeout(() => jump(left - 1, at), at - performance.now());
      };
      const observer = new MutationObserver(() => {
        if (!full()) return;
        observer.disconnect();
        stamp(viewer, [j]);
        j.replies = replies() - before;
        next();
      });
      observer.observe(viewer, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-scroll-top', 'data-pending', 'data-unparsed'],
      });
      s.jumps.push(j);
      port().scrollTop = top;
    };

    /** Scrolls by the time that has passed, from a place the parse has gone past. */
    const glide = (): void => {
      const from = performance.now();
      const length = (o.pxPerSec * o.scrollMs) / 1_000;
      const base = Math.floor(share() * Math.max(0, parsedPx() - viewPx - length));
      const move = (): void => {
        const now = performance.now();
        if (over() || now - from >= o.scrollMs) {
          s.scrolls.push([from, now]);
          if (!over()) setTimeout(() => jump(o.jumps, performance.now()), 0);
          return;
        }
        port().scrollTop = base + Math.floor(((now - from) * o.pxPerSec) / 1_000);
        requestAnimationFrame(move);
      };
      requestAnimationFrame(move);
    };

    const observer = new MutationObserver(() => {
      if (s.opened === undefined || parsedPx() < 2 * viewPx) return;
      observer.disconnect();
      glide();
    });
    observer.observe(viewer, { attributes: true, attributeFilter: ['data-parsed-px'] });
  };

  /** `value[key]`, for the feed's plain data. */
  const at = (value: unknown, key: string): unknown =>
    typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const watchFeed = (topic: string): void => {
    const feed: unknown = Reflect.get(globalThis, 'compareFeed');
    const on = at(feed, 'on');
    if (typeof on !== 'function') throw new Error('this build doesn’t open the inspection feed');
    const heard = (message: unknown): void => {
      if (at(message, 't') !== 'metrics') return;
      const metrics = at(message, 'p');
      const row = list(at(metrics, 'topics')).find((t) => at(t, 'topic') === topic);
      if (row === undefined) return;
      const watch = at(row, 'watch');
      const now = performance.now();
      s.feed.push({
        at: now,
        head: Number(at(row, 'head')),
        ...(watch === undefined
          ? {}
          : { watches: Number(at(watch, 'watches')), watchValues: Number(at(watch, 'values')) }),
        lags: list(at(metrics, 'subscriptions'))
          .filter((x) => at(x, 'topic') === topic)
          .map((x) => Number(at(x, 'lag'))),
      });
      sample();
      // The bus samples once a second: a message this late has the parse's last records in it.
      if (s.parsed !== undefined && now > s.parsed + 1_000) settle();
    };
    Reflect.apply(on, feed, [heard]);
  };

  window.compareProbe = {
    ended,
    sampled,
    settled,
    arm(options) {
      const root = editorRoot();
      if (options.feed === undefined && Reflect.has(globalThis, 'compareFeed'))
        throw new Error('this is the comparison’s own build, not the published one');
      if (options.feed !== undefined) watchFeed(options.feed);
      watchStrip(options);
      watchStatus(root);
      watchOutput(root);
      if (options.typing) watchTyping(root);
      if (options.scroll) scrollInput(root, options.scroll);
      requestAnimationFrame(frame);
    },
    action(label) {
      const files = need(document, 'section.open-files');
      let resolve = (): void => {};
      const promise = new Promise<void>((done) => {
        resolve = done;
      });
      const a: FileAction = { label, start: 0 };
      s.actions.push(a);
      window.addEventListener(
        'click',
        () => {
          a.start = performance.now();
        },
        { capture: true, once: true },
      );
      let busy = false;
      const observer = new MutationObserver(() => {
        if (files.querySelector('[data-busy]')) {
          busy = true;
          return;
        }
        if (!busy) return;
        observer.disconnect();
        a.end = performance.now();
        const said = files.querySelector('[data-message]')?.textContent;
        if (said) a.message = said;
        resolve();
      });
      observer.observe(files, { subtree: true, childList: true });
      return promise;
    },
    now: () => performance.now(),
    snapshot() {
      s.now = performance.now();
      const ms = num(document.querySelector('[data-metric="parse-time"]'), 'data-value');
      if (ms !== undefined) s.stripParseMs = ms;
      const root = editorRoot();
      const shown = num(root.querySelector('[data-stats-shown]'), 'data-stats-shown');
      if (shown !== undefined) s.statsShown = shown;
      const records = num(root.querySelector('[data-panel="summary"]'), 'data-records');
      if (records !== undefined) s.records = records;
      return s;
    },
  };
}
/* oxlint-enable unicorn/consistent-function-scoping */
