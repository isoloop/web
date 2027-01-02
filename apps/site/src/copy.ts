// Every text on the site, in one place (plan tasks 4 and 9). The wording is
// the one approved in the design prototype (concept A). Text in backticks is
// set as code.
//
// Rules for anyone editing it (ADR 0002, decision 10): Isoloop is a complete
// toolchain, not a speed fix; never "faster than native"; performance as
// measurements, with the device, the build and the tag; the cost stated
// plainly next to what it gives. Every figure names its source in the comment
// above it.
import type { EDITOR_DIAGRAMS } from '../build/diagrams.ts';

/** A table row: its heading, then one cell per column. */
type Row = [string, ...string[]];

export const site = {
  description:
    'Event-loop isolation for JavaScript apps. An open-source TypeScript library that lets you separate your app’s UI from the work behind it: each part runs on its own worker or in a shared pool, can share state over an optional message bus, and is restarted when it fails.',
};

// The features themselves (their strip line, heading and section text, with
// proof links) are in content/features/<id>.json (ADR 0004, decision 5).

/** The recording on the landing page and in /features/#containment. */
export const recording = {
  heading: 'A live recording of four isolates',
  label: 'A recording of the main thread, the bus and three event loops, scrolling as tasks run.',
  tracks: {
    main: ['Main thread', 'host'],
    bus: ['Bus', 'worker'],
    A: ['A, counter', 'own worker'],
    B: ['B, ticker', 'own worker'],
    pool: ['C and D', 'one pool'],
  } as Record<string, [string, string]>,
  legend: {
    task: 'A bar is work running on that thread; time moves to the left.',
    stuck: 'Hatched: the thread is stuck, so nothing else on it can run.',
    restart: 'A line across a track: that isolate was stopped and started again.',
    reaction: 'A hollow tick is a reaction to a record; the line points to who sent it.',
    bus: 'The demo’s own measurement records aren’t drawn.',
  },
  /** On C's and D's rows while A is down: no input, not stuck. */
  waiting: 'no count from A',
  controls: {
    group: 'Try it',
    blockC: 'Block C for 3 s',
    crashA: 'Crash A',
    blockMain: 'Block the main thread',
    restart: (ids: string[]): string => `Restart ${ids.join(' and ')}`,
    used: (label: string, used: number): string => `${label} · ${used}/3`,
    // Starts with the visible text, so the two match (WCAG 2.5.3).
    usedName: (label: string, used: number): string =>
      `${label} · ${used}/3 restarts used this minute`,
  },
  guard:
    'An isolate that crashes more than 3 times within a minute is marked failed, and the kernel stops restarting it.',
  statusLabel: 'Status',
  status: {
    waiting: 'Starting basic…',
    running: 'Recording. Everything is running.',
    unsupported:
      'This browser can’t run basic, so the recording stays empty. It needs Safari 16.4 or later, or a recent Chrome, Edge or Firefox.',
    cStuck:
      'C is stuck. D shares its loop, so D waits too. The main thread, the bus, A and B carry on.',
    poolRestarted:
      'After 2 s without a heartbeat the pool was stopped and started again. C and D caught up from the bus.',
    aCrashed: 'A crashed and was started again on its own worker. Nothing else noticed.',
    mainStuck:
      'The main thread is stuck for 3 s, so this page can’t paint, the recording included. The isolates keep running in their workers.',
    mainFree:
      'The main thread is free again. The hatched gap is where it was stuck; the isolates’ tracks kept going.',
    failed: (id: string): string =>
      `${id} crashed more than 3 times within a minute, so the kernel’s crash-loop guard stopped restarting it. It stays down until it’s restarted.`,
    restarted: (id: string): string =>
      `${id} was restarted with kernel.restart(), and its restart count starts over.`,
    budget: (used: number): string => `${used} of 3 restarts used this minute.`,
  },
  open: 'Open basic on its own page',
};

/** A use: the pattern, an example of it, and optionally what was measured on one, linked. */
type Use = [
  pattern: string,
  example: string,
  measured?: { text: string; href: string; label: string },
];

/** Whether a Δ is better or worse for the reader; `same` for no change. */
export type Verdict = 'better' | 'worse' | 'same';
/** One pair's cells in a row: A, B, and the Δ with its verdict (none for counts). */
export type PairCells = [a: string, b: string, delta?: [string, Verdict]];
export interface DeltaRow {
  label: string;
  /** One entry per pair, in the order of `pairs`. */
  cells: PairCells[];
}
export interface DeltaGroup {
  heading: string;
  rows: DeltaRow[];
}

export const home = {
  title: 'Isoloop: event-loop isolation for JavaScript apps',
  intro: {
    heading: 'Event-loop isolation for JavaScript apps',
    text: 'An open-source TypeScript library that lets you separate your app’s UI from the work behind it. Each part, UI or headless, runs on its own worker or in a shared pool, and is restarted by a supervisor when it fails. Parts can share state through an optional message bus that keeps its records. The UI stays responsive, and a block or a crash stays in its part while the rest of the app keeps running. React, Preact or plain DOM.',
    primary: 'See the features',
    // Basic and the processor run live on /examples/ (in its panels, idle until
    // Start); the plant and markets dashboards and the large-file editor open on their own pages.
    secondary:
      'The examples: two run live on the page, the dashboards and the editor on their own pages',
  },
  try: 'Try it. This is basic, the smallest example, running in this page: four isolates on three event loops. A and B have a worker each; C and D share a pool and read A’s count. Block or crash one, or block the main thread, and watch what keeps running.',
  code: {
    summary: 'Show the code behind this demo',
    intro:
      'basic’s setup, without its recording code. A restart needs no code of its own; A catches up by reading its topic from the earliest record it keeps. Type-checked against the published packages.',
    label: 'Files',
    files: { topics: 'topics.ts', isolate: 'counter.ts', host: 'main.ts' },
    more: 'basic’s full source',
    source: 'https://github.com/isoloop/web/tree/main/apps/basic',
  },

  uses: {
    heading: 'What it’s for',
    // Patterns, not examples (2026-11-18): the core promise first, then from
    // the broadest need to the narrowest. Figures live on the examples, but for
    // one sentence on parts with different owners (M9, decision 21). Its source
    // is apps/editor/shell/comparison/results/README.md: Chromium, 200 MiB.
    items: <Use[]>[
      ['Keeping one part’s load from stalling the rest.', 'live dashboards on heavy datasets'],
      ['Moving heavy work off the UI’s thread.', 'parsing, search, simulation'],
      ['Keeping state through a crash or a reload.', 'alarms, event logs, drafts'],
      // Unreliable, not hostile: isolates share the origin (isoloop/isoloop README, "Hostile code").
      ['Containing code you don’t control.', 'widgets from other teams, AI-generated components'],
      [
        'Combining parts with different owners.',
        'micro-frontends from several teams',
        {
          text: 'The large-file editor loads two separately built parts with Module Federation. Parsing a 200 MiB log keeps the main thread busy for 8.84 s with both parts on it, 1.06 s with the parser in a plain worker, and 0.80 s with each part in an isolate, which uses 1.00 s more CPU than the plain worker. Measured in Chromium on an x64 laptop CPU, 4 cores at 2.0 GHz, at isoloop/web `3612937`.',
          href: '/examples/#editor',
          label: 'How it was measured, and the other costs',
        },
      ],
      [
        'Building apps with no server behind them.',
        'data pipelines over public APIs, on a static host',
      ],
    ],
  },
  strip: { heading: 'Features', all: 'All features, with live demos' },
  gives: {
    heading: 'What it gives',
    // Source: apps/dashboards/plant/README.md, "What each build does when
    // something goes wrong", and e2e/placements.spec.ts, both unchanged at
    // plant-v0.3.1 (checked 2026-11-21). Behaviour only: the figures are in
    // the costs table below.
    caption:
      'The plant dashboard: 72 widgets on 8 machines, built three ways from the same code and data. What each build does when something goes wrong, at plant-v0.3.1.',
    head: ['', 'Native', 'Native + workers', 'Isoloop matched'],
    rows: <Row[]>[
      [
        'One widget blocks for 3 s',
        'Whole page stalls',
        'Whole page stalls',
        'Its pool stalls; data keeps flowing',
      ],
      ['With a pool per machine (split, opt-in)', '—', '—', 'Only that machine’s 8 widgets stall'],
      [
        'After the block',
        'Nothing restarts',
        'Nothing restarts',
        'The pool restarts and catches up',
      ],
      ['A widget throws', 'Down until reload', 'Down until reload', 'Restarted'],
      [
        'Alarms and events after a reload',
        'Saved at most once a second',
        'Saved at most once a second',
        'Every acknowledged record',
      ],
    ],
    more: 'Every build and placement, with sources',
  },
  costs: {
    heading: 'What it costs, and where it helps',
    // The charts' figures are the latest run in content/benchmarks.json
    // (build/benchmarks.ts): Chromium at 5 kHz, native + workers against
    // Isoloop matched, plant's DEFAULT_PLACEMENT (apps/dashboards/plant/src/url.ts).
    // The label under the intro is /benchmarks/' own (benchmarksPage.measuredOn).
    intro:
      'The plant dashboard, built natively with workers and with Isoloop in the dashboard’s default placement, `matched`. Chromium at 5 kHz, medians of 5 interleaved rounds.',
    base: 'Native + workers',
    value: 'Isoloop matched',
    helps: 'Where it helps',
    costs: 'What it costs',
    charts: {
      mainThread: 'Main thread busy',
      typing: 'Typing, median',
      cpu: 'CPU, all threads',
      memory: 'Memory after GC',
    },
    notes: [
      'Each difference is the median of the differences measured in each round, so it can differ from the difference of the two medians.',
      'The native builds keep their data in a small store written for this app, with no message bus. They don’t contain a blocked widget, restart a crashed one, replay data to it, check grants or schemas, or keep acknowledged history. The extra CPU and memory pay for those features.',
    ],
    benchmarks: 'Every figure, at both rates and in every engine, with the method',
    // The examples' tables (plant's `desktop` block) still use these.
    delta: 'Δ',
    verdicts: { better: 'better', worse: 'worse', same: 'no change' } as Record<Verdict, string>,
    findings: 'Findings',
    more: 'The full results, with the method',
  },
  limits: {
    heading: 'What Isoloop can’t hide',
    // Source: isoloop/isoloop RFC 0001, "What no adapter can hide".
    items: [
      'Synchronous layout reads (getBoundingClientRect, offsetWidth) and synchronous focus and scroll. An isolate asks the host and gets a promise back.',
      'Third-party code that reaches for window, document.body or localStorage. An isolate gets a DOM subset sized to what Preact and React use.',
      'Drag and drop, text selection and canvas drawing tied to pointer timing. Canvas isolates can draw to an OffscreenCanvas instead.',
      'Timing every callback. Every worker times the timer, animation-frame, microtask and message callbacks of its isolates, to report how busy it is, with or without automatic placement. An empty callback costs 0.2 to 3.6 µs more, depending on the engine, so a worker that runs 10,000 callbacks a second spends up to about 36 ms of each second on it. Promise continuations aren’t timed. Measured on an x64 CPU with 4 cores capped at 2.0 GHz, in Chromium 159, Firefox 159 and WebKit 27.2, on 2026-11-25 (library commit 9912d5b).',
      'Records in groups. While a stream is busy, a record can wait for the window of its subscription or group. On a busy stream the window is about 4 ms, because browsers raise a timer set from inside another timer to at least 4 ms; that is the platform’s rule, not an Isoloop measurement. Several records can reach a handler in the same task. KernelConfig.bus.delivery (experimental) sets the window or turns it off.',
      'The cost. Every worker, the bus and the kernel take CPU, memory and start-up time, as the charts above show.',
    ],
    /** The docs' page of the same name (/docs/limits/), with the full list. */
    more: 'The full list, in the docs',
  },
  how: {
    heading: 'How it works',
    // Sources: isoloop/isoloop docs/diagrams (runtime topology, restarts),
    // ADR 0015 (pools), docs/guide/pools.md (start positions, isoloop#186),
    // docs/guide/supervision.md (supervisor.maxRestarts and withinMs, 3 and
    // 60 000 by default; from 0.1.1 a fourth crash fails the isolate unless it
    // ran for healthyAfterMs before one of them, isoloop#390, #409; time the
    // page's main thread was late doesn't count, capped at 3x, #389), docs/guide/bus.md
    // (`from`, persistent topics), the how-it-works rendering step (the compositor).
    text: [
      'Your app’s host runs on the page’s main thread. Each isolate runs in a worker, either one of its own or a pool it shares with others. A visual isolate renders with React, Preact or plain DOM in its worker, and the host applies its DOM changes to the page once per frame and sends input back.',
      'Isolates don’t call each other. They publish records to topics and subscribe to them, through a message bus that runs in a worker of its own and keeps each topic’s records for as long as its retention says. A persistent topic is also written to disk, so it survives a reload.',
      'A supervisor watches every worker’s heartbeat. When an isolate’s own code fails, it alone is restarted. When a worker stops responding, or fails in a way no single isolate can be blamed for, the worker is replaced with every isolate in it. Time the page’s own main thread was late isn’t held against a worker. It restarts a crashed isolate up to a set number of times, 3 by default, and fails it on the next crash unless it ran for a set time before one of them, 60 s by default; one that runs that long between crashes keeps being restarted. A restarted isolate reads each topic from where its subscription says: only new records, everything retained, or after its last commit.',
    ],
    link: 'How it works, part by part',
  },
  install: {
    heading: 'Install',
    platform: 'Isoloop runs in the browser.',
    // ADR 0019 at the pin: a 0.x minor may break, a patch doesn't, and only
    // the latest release is supported.
    // Built from the docs pin's version: `release/0.N` pins a release, `main`
    // a preview (x.y.z-next.N), served at next.isoloop.dev (ADR 0007).
    label: installLabel,
    command: installCommand,
    guide: 'The hosting guide',
    /** The docs' first page (/docs/getting-started/), from an empty Vite app to a running isolate. */
    start: 'Getting started',
  },
};

export const featuresPage = {
  title: 'Features',
  /** <title> and the link preview only (ADR 0006, as amended). */
  searchTitle: 'Features: fault isolation, message bus and replay',
  description:
    'What Isoloop gives you, and what it costs: containment, restart and catch-up, the message bus, retention and replay, durable history, placement, automatic placement, tools for agents, devtools, your framework, Module Federation, safety, and the cost.',
  heading: 'What Isoloop gives you, and what it costs',
  notes: { label: 'The features, one note each, by group' },
  tabs: {
    label: 'Features, by group',
    /** The pager under each group (src/pages/steps.tsx, Pager). */
    previous: 'Previous',
    next: 'Next',
    pager: 'Previous and next',
    names: {
      isolation: 'Isolation',
      bus: 'Bus',
      placement: 'Placement',
      tools: 'Tools and frameworks',
      safety: 'Safety',
      cost: 'Cost',
    },
    /** The groups' anchors; a feature's own id is its section's, so these differ from every one. */
    ids: {
      isolation: 'isolation',
      bus: 'messaging',
      placement: 'pools',
      tools: 'tools',
      safety: 'security',
      cost: 'costs',
    },
  },
  containment: {
    caption:
      'A bar is work on that loop, and time moves to the left. Hatched means the loop is stuck. A line across a track means that isolate was stopped and started again. C and D share one loop; placement decides that. C and D read A’s count, so they tick when A does. When A is down they wait for its next record; their own work carries on.',
  },
  restart: {
    rows: { loop: 'Loop', reads: 'Reads' },
    stuck: 'stuck: no heartbeat',
    again: 'started again',
    key: {
      commit: 'its last commit',
      again: 'read before it got stuck, and read again',
      fresh: 'arrived while it was down, read after the restart',
    },
    caption:
      'A subscription from `committed`: it had read to 4139 and committed 4137 when it got stuck.',
  },
  bus: {
    topics: [
      ['count.v1', 'from A'],
      ['primes.v1', 'from C'],
      ['note.v1', 'from D'],
    ] as [string, string][],
    status: 'Records arrive on three topics. C reads count.v1; D reads all three.',
    rejected: 'rejected: invalid',
    caption:
      'Each box is a record and its offset in that topic. The tags under a topic show the last record each reader read there. A crossed-out box is a publish the bus rejected because it failed the schema: every 11 s D sends an empty note.',
    guide: 'The bus guide',
  },
  replay: {
    tape: 'note.v1, as D reads it',
    crashD: 'Crash D',
    restartD: 'Restart D',
    status: {
      reading: 'D reads each note as it arrives.',
      crashed:
        'D crashed and was started again. It subscribes from earliest, so it reads the retained notes again.',
      again: (n: number): string =>
        `D read ${n} note${n === 1 ? '' : 's'} again, from the start of what note.v1 retains. None were lost.`,
      failed:
        'D crashed more than 3 times within a minute, so the kernel’s crash-loop guard stopped restarting it. Restart D to bring it back.',
    },
    caption:
      'Each cell is a note and its offset. Shaded cells are notes D had read before the crash and read again after it.',
  },
  durable: {
    head: ['Topic', 'Before the reload', 'After the reload'],
    caption:
      'Only one tab’s bus owns the files. In a second tab, or where the browser can’t open them (some private windows), persistent topics run in memory and the kernel emits `bus:durability_degraded`.',
  },
  placement: {
    layouts: [
      ['Own workers', '4 loops', [['A'], ['B'], ['C', 'hit'], ['D']]],
      ['As in basic', '3 loops', [['A'], ['B'], ['C and D', 'hit']]],
      ['One pool', '1 loop', [['A, B, C and D', 'hit']]],
    ] as [string, string, [string, string?][]][],
    caption:
      'The same four isolates in three placements. When C blocks, everything hatched stalls with it. In the plant dashboard a small headless isolate costs about 0.2 MB in a pool, against 2.8 MB on its own worker.',
    more: 'When to pool, with the plant’s figures',
  },
  // Source: isoloop/isoloop docs/guide/balancer.md, "Moving", "The quarantine"
  // and "Packing back", at the library pin; the defaults are its options'.
  balancer: {
    caption:
      'What moves an isolate, with the defaults. The balancer decides every 500 ms over the last 3 s, and moves an isolate for load at most 3 times in 5 minutes, with its quarantine, bisect and fold moves counted among the 3.',
    head: ['When', 'What the balancer does'],
    rows: <Row[]>[
      [
        'An isolate blocks its pool for over 100 ms twice within 60 s, or crashes',
        'Moves it to the quarantine pool until it has been quiet for 30 s, a window that doubles with each repeat offence, up to 2 minutes. One that has used its 3 moves stays until the oldest is 5 minutes old',
      ],
      [
        'A pool lags over 50 ms for 3 s, or its members use 80 % of a core or more',
        'Moves the heaviest member to a pool with room, or to a new one within the cap',
      ],
      [
        'A pool is killed for blocking and no heartbeat names the culprit',
        'Moves half its members to quarantine; whichever half blocks again holds the culprit',
      ],
      [
        'The backlog the app reports for an isolate grows over two 10 s windows in a row',
        'Gives the isolate a pool of its own if the cap allows, else a less loaded pool. A second quarantine pool folds into the first to free a worker for it',
      ],
      [
        'Every isolate in a pool stays steady for 60 s',
        'Moves them one at a time into another pool that stays under 40 % with all of them, freeing a worker',
      ],
      [
        'The kernel gives up on an isolate',
        'Marks it failed and leaves it alone until the app restarts it',
      ],
    ],
    guide: 'The balancer guide',
    example: 'Watch it move tasks in the processor example',
  },
  // Source: isoloop/isoloop docs/guide/agents.md, at the library pin.
  agents: {
    guide: 'The Agents guide',
    example: 'The markets dashboard’s two tools',
  },
  // Source: isoloop/isoloop docs/guide/devtools.md, at the library pin.
  devtools: {
    guide: 'The devtools guide',
    example: 'The plant dashboard with the panel open',
  },
  federation: {
    guide: 'The Module Federation guide',
    example: 'The large-file editor example, with its measurements',
  },
  frameworks: {
    tabs: [
      ['react', 'React'],
      ['preact', 'Preact'],
      ['vanilla', 'Plain DOM'],
    ] as [string, string][],
  },
  safety: {
    facts: [
      [
        'Grants',
        'Each isolate lists the topics it may publish and subscribe to. Anything else is rejected with `forbidden`. Isolates in one pool share a worker and can reach each other’s ports, so treat a pool as holding all its members’ grants.',
      ],
      [
        'A sanitised DOM',
        'Every tag and attribute an isolate renders passes the host’s registry first. Unknown tags become `div`, script-capable tags and `on*` attributes are never created, and URLs are limited to http(s), mailto and relative ones.',
      ],
      [
        'No inline scripts',
        "The workers are same-origin module files, so a page can run Isoloop under `script-src 'self'`. The host writes the `style` an isolate renders through the element’s `style` object, which CSP doesn’t govern, so a page that shows a surface needs only `style-src 'self'` too.",
      ],
    ] as [string, string][],
  },
  cost: {
    /** ADR 0005, amended 2026-11-24: the cost panel links to /benchmarks/. */
    benchmarks: 'Every figure as a chart, on the benchmarks page',
    more: 'Every recorded run, per device and build',
  },
};

/**
 * Isoloop and the alternatives (ADR 0002 and ADR 0005, amended 2026-11-24): the
 * home page's short table and the Compared group on /features/. The marks, notes
 * and sources are content/alternatives.json.
 */
export const compared = {
  /** Each mark's name, read by screen readers and shown as the icon's tooltip. */
  marks: { yes: 'Yes', partial: 'Partial', no: 'No' },
  /** Under each name on /features/#compared: "Docs, checked 24 November 2026". */
  docs: 'Docs',
  checked: 'checked',
  home: {
    heading: 'Compared with the alternatives',
    intro:
      'Other tools move work off the main thread or keep one part of a page from breaking another. Each does part of what Isoloop does, and some do one part better. The marks come from each project’s own docs.',
    caption: 'What each one provides, from its own docs.',
    rowHead: 'Tool',
    more: 'Every mark with its source, and where each alternative is the better choice',
  },
  features: {
    /** The rail group, its anchor, and its one item (the section's id differs from the group's). */
    group: 'Compared',
    id: 'compared',
    item: 'Isoloop and the alternatives',
    itemId: 'alternatives',
    heading: 'Isoloop and the alternatives',
    text: [
      'Six other ways to move work off the main thread or contain it, next to Isoloop. Each mark comes from that project’s own docs, linked under its name with the date they were checked.',
      'There are no benchmarks here: these tools do different jobs, so the table compares what each one does.',
    ],
    caption: 'What each one provides, from its own docs.',
    betterHeading: 'Where an alternative is the better choice',
  },
};

// Sources, at the library pin (apps/site/library.lock): DEFAULT_SUPERVISOR_CONFIG
// and DEFAULT_BACKOFF (packages/host/src/supervisor), KernelConfig and
// IsolateManifest (packages/host/src/kernel/kernel-types.ts), SubscribeOptions and
// BusClientOptions (packages/runtime/src/bus-client.ts), DEFAULT_COMMIT_INTERVAL_MS
// (packages/protocol/src/commits.ts); ADRs 0007 (the bus crash), 0008 (isolates
// and surfaces), 0010 and 0011 (the render bridge), 0015 (visual pools);
// docs/guide/pools.md (start positions, isoloop#186); a pool's port for its
// members' watches: connectHub (packages/host/src/bus/controller.ts) and
// createLoader (packages/host/src/kernel/loader.ts).
export const howItWorks = {
  title: 'How Isoloop works',
  description:
    'A walkthrough of the Isoloop runtime: the host and its isolates, workers and pools, the message bus, rendering from a worker, the supervisor, restarts and catch-up, persistence and bus crashes, and grants.',
  heading: 'How Isoloop works',
  intro: [
    'Your app’s host runs on the page’s main thread, and its parts run as isolates in workers. Isolates don’t call each other. They publish records to topics on a message bus, which runs in a worker of its own. A supervisor in the host watches every worker and restarts what fails.',
    'Each step below covers one part, with its code and its diagram. The diagrams are drawn from the library’s code, and a test there checks their states, timings and counts against it.',
  ],
  /** Under each step, as a footnote, before the short sha. Where the diagrams come from is in the intro. */
  pinned: 'Diagrams from isoloop/isoloop at',
  overview: {
    heading: 'The parts at a glance',
    text: [
      'Four threads: the main thread, an isolate on a worker of its own, a pool of three, and the bus worker. The main thread runs your host code and the kernel it creates: the supervisor, the compositor that applies each isolate’s DOM changes, and the bus controller.',
    ],
  },
  open: 'Open full size',
  /** The steps in the rail: one short name per step, in order. */
  nav: {
    label: 'Steps',
    names: {
      overview: 'Overview',
      host: 'Host',
      placement: 'Pools',
      bus: 'Bus',
      render: 'Rendering',
      supervisor: 'Supervisor',
      restart: 'Restarts',
      busCrash: 'Persistence',
      safety: 'Safety',
    },
    previous: 'Previous',
    next: 'Next',
    pager: 'Previous and next',
  },
  /**
   * How to read each diagram, in words. Sources: each diagram's JSON at the pin
   * (its components, connections, messages and cards), which the library's
   * drift test checks against the code.
   */
  reading: {
    heading: 'Reading the diagram',
    parts: 'What’s in it',
    steps: 'Follow the arrows',
    diagrams: {
      'runtime-topology': {
        lead: 'Each large box is one thread. Cards inside a box are the pieces that run on that thread. Solid lines carry messages; dashed lines are heartbeats, and the import of an isolate’s module.',
        parts: [
          [
            'Main thread, along the top',
            'Your host app, which calls `createKernel`, and the kernel it creates. The supervisor, which starts workers and watches their heartbeats. The compositor, which applies isolates’ DOM changes to their surfaces once per animation frame. The bus controller, which hands out bus ports and supervises the bus worker. The host connection, the host’s own port for `kernel.subscribe`.',
          ],
          [
            'Own worker, middle left',
            'One isolate, with its own JavaScript realm and document. Isolate modules, left of it, are the files the worker imports.',
          ],
          [
            'Pool worker, middle right',
            'Three isolates on one thread: a headless member and two visual members, each with a root in one shared document.',
          ],
          [
            'Bus worker, along the bottom',
            'The broker, which checks grants, schemas and duplicates; the log engine, which encodes and stores records; and the topics’ logs.',
          ],
          [
            'Below the bus worker',
            'OPFS segments, the files persistent topics are written to. Only the tab holding the `isoloop-bus` Web Lock writes them.',
          ],
        ] as [string, string][],
        steps: [
          'Isolate code never runs on the main thread. The main thread runs your host app and the kernel, which applies patches.',
          'The host app calls `spawn`. The supervisor starts a worker and sends it `init`, one per member in a pool, and the worker imports the isolate’s module.',
          'A visual isolate sends patches, its DOM changes, to the compositor, which applies them to the isolate’s surface.',
          'Each isolate has a port of its own to the broker, one per member in a pool, so records go from one isolate to another without passing through the main thread. The host app’s own records do reach it.',
          'The broker appends what it accepts through the log engine; persistent topics also go to OPFS.',
          'The dashed lines back to the main thread are heartbeats: one per worker to the supervisor, and the bus worker’s beat and metrics to the bus controller.',
        ],
      },
      placement: {
        lead: 'The same three isolates, placed two ways. Each large box is one thread.',
        parts: [
          [
            'Left: own workers',
            'Isolates A and B (visual) and C (headless), each in a worker of its own: three threads.',
          ],
          [
            'Right: one pool',
            'The same three as members of the pool `charts`: one thread, one shared document with a root for each visual member.',
          ],
          [
            'Top and bottom',
            'The kernel, where the manifest’s `pool` decides the placement, and the bus worker.',
          ],
        ] as [string, string][],
        steps: [
          'On the left the kernel starts three workers and sends each one `init`; on the right, one worker and three `init`s.',
          'Either way each isolate has a bus port of its own, three in all. The pool’s worker has one more, which its members’ watchers share; the diagram doesn’t show it. Grants, subscriptions and committed offsets stay per isolate, and so do the surface, the frame budget and the restart count.',
          'What the pool members share: one event loop and its timers, the globals, the document, and their fate when the worker fails.',
        ],
      },
      'bus-publish': {
        lead: 'One record, from left to right, through five columns: Produce, Gate, Order, Log and Consume. Red lines end in a rejection.',
        parts: [
          ['Produce', 'An isolate publishing on its own port, or the host with `kernel.publish`.'],
          [
            'Gate',
            'The grants and the size limit, then the schema. Topics under `isoloop.` belong to the kernel.',
          ],
          [
            'Order',
            'On a persistent topic, the duplicate check: each publish carries its producer, instance and sequence number, so a re-sent one gets its original offset. Anything that fails a gate goes to Rejected, and nothing is appended.',
          ],
          [
            'Log',
            'The log engine encodes the record, checks the storage quota and appends it. A persistent topic’s batch is written to OPFS first, then acknowledged; records evicted from memory are read back from disk.',
          ],
          [
            'Consume',
            'Subscribers, a consumer group (experimental) whose members each get some of the records (by key), and the committed offsets.',
          ],
        ] as [string, string][],
        steps: [
          'The publisher sends the record; the gates check it in order.',
          'An accepted record gets an offset in the topic’s log, and the publisher gets its answer: the offset, or the error.',
          'The bus delivers it to each subscription in order, while the subscription has credit. A subscription that is idle gets it at once. One that was just sent records gets the next ones together, after a short window. Delivery is at least once.',
          'Each subscriber commits what its handlers finished, every 100 ms by default, which also returns credit.',
        ],
      },
      rendering: {
        lead: 'One visual isolate’s frame. The top row runs left to right, from the isolate’s code to the page; the rows below carry events and host calls back to the worker.',
        parts: [
          [
            'Isolate’s worker',
            'The isolate’s UI code, React, Preact or plain DOM, changes the worker’s `document`: the isoloop-dom subset. The recorder turns every change in one microtask into one batch. `ctx.host` and event dispatch live here too.',
          ],
          [
            'Compositor',
            'One queue per surface. Each animation frame it applies queued batches round-robin across surfaces while 8 ms of work lasts; the first batch of a frame always applies, and a batch is never split.',
          ],
          [
            'Applier + registry',
            'Writes each batch into the surface. Every tag, attribute and URL passes the registry first: unknown tags become `div`, and no script-capable tag or `on*` attribute is ever created.',
          ],
          [
            'Surface shadow root',
            'The `<iso-surface>` on the page. The kernel’s `styles` and the isolate’s `ctx.styles` are adopted here and don’t leak out.',
          ],
          [
            'EventBridge and Router',
            'Delegated listeners on the shadow root. An event goes back only if the isolate listens for it on the target or an ancestor; with routing on, same-origin link clicks go to the router.',
          ],
          [
            'Host calls',
            '`measure`, `focus`, `scrollIntoView` and `requestCanvas` run in the compositor’s frame; `navigate` goes to the router, and needs the `navigate` grant.',
          ],
        ] as [string, string][],
        steps: [
          'The isolate renders; the subset records the changes, and at the end of the microtask they leave as one `patch`, with any new stylesheets.',
          'The compositor queues the patch and applies it in the next frame that has budget for it; the applier sanitises and writes it.',
          'A click on the surface reaches the EventBridge, which sends the worker an event naming its target and the listeners on its path. The worker dispatches it with capture and bubble.',
          '`ctx.host.measure(node)` first sends what the recorder holds. The call runs after every batch sent before it, so it measures their layout. `requestCanvas` answers with an `OffscreenCanvas` instead.',
        ],
      },
      'isolate-lifecycle': {
        lead: 'The supervisor’s states for one isolate. The main path runs along the middle; failures branch off it.',
        parts: [
          [
            'The main path',
            'Restarting (a spawn queued, after the backoff), Loading (the worker started and sent `init`; ready within 10 s), Running (a heartbeat every 100 ms), Stopped (`kernel.stop`).',
          ],
          [
            'Blocked',
            'No heartbeat for 400 ms: the loop is busy but still alive, and a busy overlay covers its surface. A heartbeat brings it back to Running.',
          ],
          ['Crashed', 'Passed through on the way to a restart. It emits `isolate:crash`.'],
          [
            'Failed',
            'The restart limit was reached: the fallback shows and the host gets `isolate:failed`.',
          ],
          [
            'Suspended',
            'Opt-in: an idle isolate’s worker is shut down and its offsets are kept. It wakes back into Loading.',
          ],
        ] as [string, string][],
        steps: [
          'An isolate crashes from Running on a fatal error or a pool crash, from Blocked after 10 s without a heartbeat, and from Loading on a timeout or a version mismatch.',
          'Under 3 restarts within 60 s it goes back to Restarting, after a backoff that starts at 250 ms and doubles each time (at most 4 s). Past the limit it’s Failed.',
          'Some crashes go straight to Failed, because a restart can’t change them: a render format or version the host doesn’t speak, or a bus that couldn’t load its contracts.',
        ],
      },
      'restart-own-worker': {
        lead: 'A sequence: time runs down the page. The columns are isolate C’s old worker, the kernel, the bus worker and C’s new worker.',
        parts: [
          ['Crash', 'C’s old worker reports a fatal error, or fails.'],
          ['Respawn', 'After the backoff, a new worker for C.'],
          ['Replay and first paint', 'C reads its topics back and draws again.'],
        ] as [string, string][],
        steps: [
          'The kernel terminates the old worker and detaches C’s port from the bus. C’s committed offsets are kept: they belong to C, not to its worker.',
          'After the backoff, the kernel attaches a new port for C, then starts the new worker with it.',
          "The new C subscribes with `from: 'committed'`, and the bus delivers from the record after its last commit; up to one commit interval of what C had handled comes back.",
          'C reports ready, sends its first paint and commits again. Every other isolate kept running throughout.',
        ],
      },
      'restart-pool': {
        lead: 'A sequence in two parts, with time running down the page. The columns are the pool’s worker with members A, B and C, the kernel, the bus worker and a new pool worker.',
        parts: [
          ['Top part', 'A member’s own error: only B restarts.'],
          ['Bottom part', 'The worker fails: every member restarts.'],
        ] as [string, string][],
        steps: [
          'B reports a fatal error of its own. The kernel shuts B down alone; A and C keep the worker and keep running.',
          'After B’s backoff, the kernel gives B a new bus port and starts it again in the same worker. B subscribes from its own commits.',
          'Later, the worker stops sending heartbeats for 10 s, or fails. Every member crashes with that reason, and the kernel terminates the worker.',
          'The kernel gives all three members new bus ports, starts a new worker and sends each member its `init`. Each one reads on from its own commits.',
        ],
      },
      'bus-crash-reattach': {
        lead: 'A sequence in three parts, with time running down the page. The columns are an isolate, the kernel’s bus controller, the old bus worker, the new one, and OPFS.',
        parts: [
          ['The bus fails', 'The isolates keep running.'],
          ['New bus, ports moved at once', 'Each isolate gets a port to the new bus.'],
          ['Restore and resume', 'Persistent topics come back from OPFS.'],
        ] as [string, string][],
        steps: [
          'An isolate publishes and gets no answer: it keeps the publish. The old bus stops beating or fails, and the kernel terminates it.',
          'The kernel starts a new bus worker and attaches every isolate’s port to it at once; the new bus holds what arrives until it’s ready. Each isolate subscribes again and re-sends its unanswered publishes.',
          'The new bus takes the storage lock (waiting up to 2 s) and restores the persistent topics’ segments. Their subscriptions resume after the last commit; memory topics send a reset instead.',
          'The new bus reports ready, and suspended headless isolates wake. If the bus crashes twice while loading, it sets the newest segment aside and starts from the one before.',
        ],
      },
    },
  },
  sections: {
    host: {
      heading: 'The host and its isolates',
      text: [
        'The host is your page’s own code. It creates one kernel with `createKernel`, giving it the topics and the worker files that `@isoloop/vite` builds, and starts each isolate with `kernel.spawn`.',
        'Importing a module with `?isolate` gives its URL: `@isoloop/vite` builds it to run in a worker, so `src` is a URL, not code the host imports. The topics module goes in twice: as a URL, for the bus worker to import, and as a list the host reads.',
        'An isolate is a module whose default export is `defineIsolate(…)`: a `start(ctx)` function, or a React or Preact component through an adapter. The object passed to `spawn` is its manifest. It names the module, the element the isolate renders into (its surface) and its grants. An isolate with no surface is headless: it gets the same supervision and bus, and its `ctx.root` is `undefined`.',
        '`start` gets a context: `ctx.bus` for topics, `ctx.root` to render into, `ctx.host` for host calls (measure, focus, scroll, navigate), and `ctx.reportError` and `ctx.onShutdown`.',
      ],
      code: {
        label: 'A host and the isolate it spawns',
        host: 'main.ts',
        isolate: 'counter.ts',
      },
    },
    // Figures: isoloop/isoloop docs/guide/pools.md, "When to pool", from the
    // plant's matched comparison (apps/dashboards/plant/comparison/matched-v2).
    placement: {
      heading: 'Workers and pools',
      text: [
        'Each isolate runs in a worker: a thread of its own, with its own event loop. By default an isolate gets a worker to itself. With `pool` in its manifest, it shares one worker with every isolate that names the same pool.',
        'A pool saves memory. In the plant dashboard’s matched comparison, a small headless isolate cost about 0.2 MB in a pool, against 2.8 MB on its own worker; in return its members stall and restart together, as the next paragraph says. Measured on a build before 0.1 (`@isoloop/*@0.0.0-next.d028bc1`) in Chromium, on 4 physical cores fixed at 2.0 GHz, medians of 5 rounds, memory after GC 16 s after load.',
        'Members share an event loop. One that blocks stalls them all, and a worker error restarts them all; an error a member reports as its own restarts only that member (the Restarts step has the details). They also share one document, so they can read each other’s DOM and input, and they can reach each other’s bus ports, so a pool holds all its members’ grants. Pool only isolates you trust together, and keep widgets that handle secrets on their own worker.',
        'The kernel never pools on its own. Placement is the manifest’s choice, or that of the opt-in, experimental `@isoloop/balancer`, which moves isolates between pools as their load changes.',
      ],
      link: 'The pools guide: when to pool, with the plant’s figures',
      results: 'The plant’s matched comparison',
    },
    // Sources: topic() options (packages/bus/src/topic.ts: retention kinds,
    // `reply`, `durability`, the 256 KiB size limit), the broker's group
    // assignment (packages/bus/src/broker.ts: key hash, round-robin keyless),
    // SubscribeOptions and BusClientOptions (packages/runtime/src/bus-client.ts).
    bus: {
      heading: 'Topics, records and the bus',
      text: [
        "A topic is declared once, in a contracts module that the host, the bus and every isolate import; its default export, `contracts(…)`, is the list the host passes to `createKernel`. A topic has a name (with its major version, by convention, as in `count.v1`), a schema (from any Standard Schema library; zod here) and a retention: `{ kind: 'last-n', n }` keeps the last n records, `{ kind: 'time', ms }` the records younger than `ms`, and `{ kind: 'compacted' }` the latest record per key.",
        "By default a topic lives in the bus worker’s memory. `durability: 'persistent'` also writes it to disk, so it survives a reload and a bus crash (the Persistence step). A topic with a `reply` schema also takes requests, which are experimental: `ctx.bus.request` publishes one and waits for its reply, 30 s at most by default. A request takes one reply, and a reply that fails the `reply` schema rejects it with `reply_invalid`. An isolate answers with `ctx.bus.reply`, and the page can answer with `kernel.respond` (experimental).",
      ],
      flow: [
        'Each isolate has a direct message channel to the bus worker, so a record goes from one isolate to another without passing through the main thread. What does reach the main thread is the page’s own: the records it publishes, those on topics it subscribes to or answers, its requests and their replies, and the current values of topics it watches.',
        'A publish is checked in order: the publisher’s grants and the record’s size (256 KiB by default), then the topic’s schema, and on a persistent topic a duplicate check. Then it’s appended to the topic’s log and gets an offset, and `publish` resolves; on a persistent topic, once the record is written to disk. A rejected one rejects with a `BusError`.',
        'A subscription starts where its `from` says: `latest` (the default) for new records only, `earliest` for everything the topic retains, or `committed` to read on after its last commit. It gets the topic’s records in offset order. Subscribers that name the same `group` share the topic: each record goes to one of them, by its key (round-robin when it has none), so each key’s records stay in order.',
        'The bus sends each subscription up to 1,000 records ahead of what it has handled. The subscriber commits each record once its handler settles; the commits go out every 100 ms by default, or sooner once half the credit is used. Delivery is at least once: after a crash, up to one commit interval of records can come again, so a handler must be safe to run twice. A subscription that was sent a delivery gets the records that arrive within its window (1 ms by default) together, up to 64 in one delivery. Its handler still runs once per record, in order. A consumer group has one window for all its members. `KernelConfig.bus.delivery` sets the window and the cap, and it’s experimental.',
      ],
    },
    // Sources: ADRs 0010, 0011 and 0015 (the render bridge, pools' portal
    // roots); packages/host/src/events.ts (forwarded events, submit, links);
    // KernelConfig `styles`, `components`, `compositor` and IsolateContext
    // `styles`, `portalRoot`, `host` (requestCanvas) at the pin.
    render: {
      heading: 'Rendering from a worker',
      text: [
        'A worker has no DOM. A visual isolate gets a small DOM subset as its `document`, enough for React, Preact and plain DOM code to run unchanged. The subset records each change (insert, move, remove, text, attribute, listener) and sends the host one batch per microtask.',
        "On the host, the compositor applies each isolate’s batches to its surface, with a budget of 8 ms of DOM work per frame. Every tag, attribute and URL passes the host’s component registry first, so an isolate can’t create a script or an `on*` handler. The same registry lets isolates render the host’s own design-system elements by name: with `components: { 'iso-button': { tag: 'ds-button', attributes: ['variant'] } }`, an isolate’s `<iso-button>` becomes a `<ds-button>` on the page.",
        'Each surface is a shadow root, so the page’s stylesheets don’t reach it; inherited properties, such as the font, still do. The kernel’s `styles` are adopted into every surface, and an isolate adds its own with `ctx.styles(css)`. Modals, tooltips and menus that libraries render into `document.body` go into `ctx.portalRoot`, inside the isolate’s own surface.',
        'Input on a surface goes back to the worker as data, and is dispatched there with capture and bubble. Functions never cross the boundary. What needs the real page, the isolate asks the host for through host calls: `ctx.host.measure`, `focus` and `scrollIntoView` for a node, `requestCanvas`, which hands the isolate an `OffscreenCanvas` to draw on from the worker, as charts do. `navigate` changes the URL, and needs the `navigate` grant.',
      ],
      differs: {
        heading: 'What changes for your code',
        items: [
          'Layout reads are asynchronous: `await ctx.host.measure(node)` instead of `getBoundingClientRect()`.',
          'An isolate can’t call `preventDefault` in time. The host always prevents `submit`, and same-origin link clicks go to the router.',
          'Only these events reach the worker: click, dblclick, input, change, keydown, keyup, submit, focusin, focusout, pointerdown and pointerup; pointer moves, at most one per frame; and scroll, at most one per frame for each scrolled element. There’s no wheel or drag yet.',
        ],
      },
      code: 'The Host step’s counter, as a component',
    },
    // Sources: DEFAULT_SUPERVISOR_CONFIG, DEFAULT_BACKOFF, KernelConfig
    // `heartbeat` and `supervisor`, IsolateManifest `fallback`, Kernel `stop`
    // and `restart`, the worker's heartbeat timer (packages/runtime/src/bootstrap.ts).
    supervisor: {
      heading: 'The supervisor',
      text: [
        'Every worker sends a heartbeat, by default every 100 ms. The heartbeat is a timer in the worker’s own event loop, so any long task delays it; each beat also reports how late it was (`lagMs` on `isolate:beat`), which the balancer reads. With no heartbeat for 400 ms, the worker’s isolates count as blocked: busy, not dead, and a busy overlay covers their surfaces.',
        'With no heartbeat for 10 s, the worker is terminated and its isolates are restarted. The default is long on purpose, so a slow but working loop isn’t killed; apps shorten it with `heartbeat.killAfterMs` (the landing page’s demo uses 2 s).',
        "An isolate also crashes when its code throws a fatal error, when its worker fails, or when it isn’t ready within 10 s of its spawn. Restarts back off from 250 ms, doubling up to 4 s. After 3 restarts within 60 s, the next crash leaves it failed. A visual isolate then shows its fallback, by default a message and a Retry button, or what the manifest’s `fallback` draws, and the host gets `isolate:failed`; `kernel.restart` brings it back. `supervisor: { strategy: 'never' }` turns restarts off, for tests and debugging.",
        'A subscription handler that throws isn’t a crash. The isolate keeps running and reports `isolate:error`, and that subscription stops committing, so its records come back on the next start.',
        '`kernel.stop(id)` sends shutdown: the isolate’s `onShutdown` handlers get 1 s, its last commits go out, then its worker goes.',
      ],
    },
    // Sources: SubscribeOptions `from` and `group` (packages/runtime/src/bus-client.ts),
    // the compositor's `reset` on restart (packages/host/src/compositor.ts), ADR 0015
    // decision 8; the replay cost: isoloop/isoloop docs/guide/pools.md,
    // "When to pool", the `one` row.
    restart: {
      heading: 'Restarts and catch-up',
      text: [
        'Keep what must survive a restart in a topic: anything else in the isolate’s memory is lost. A restart is a new instance, and it rebuilds its state from the bus. Meanwhile its surface is blank, and it fills again on the new instance’s first paint.',
        'Each subscription starts where its `from` says, as on the first start. A subscription in a consumer group (experimental) that has committed resumes after the group’s commit, whatever its `from`.',
      ],
      from: [
        '`latest`, the default: live values where only the newest matters, such as a ticker or a status.',
        '`earliest`: state rebuilt from what the topic retains, as the counter does.',
        '`committed`: work done once per record, such as jobs or alerts. It reads on after its last commit, so it sees again what it had read but not yet committed: the at-least-once delivery of the Bus step.',
      ],
      cost: 'With `earliest`, every restart replays everything the topic retains, and in a pool every member replays on the pool’s one thread. So the longer a topic’s retention, the longer such a restart takes to catch up, and the pools guide measured it growing over a long run. Keep retention to what a restart needs.',
      costLink: 'The pools guide, with the plant’s figures',
      pool: 'On its own worker, a crash restarts that isolate alone. In a pool, what restarts depends on who failed. An error the runtime can pin on one member restarts that member alone: `start()` throwing, an error the member reports with `ctx.reportError`, or a render error the React or Preact adapter catches (the adapters report it that way). A block, or a plain throw from an event handler, a timer or a scheduler the members share, is the worker’s error: the worker goes down, and every member restarts in a new one.',
    },
    // Sources: ADR 0007 (durability, group commit, reattach, dedup, safe mode),
    // KernelEvents `bus:*` and IsolateManifest `bus.onReset` (packages/host/src/kernel/kernel-types.ts),
    // SubscribeOptions `onReset`, the broker's `quota_exceeded`.
    busCrash: {
      heading: 'Persistence and bus crashes',
      text: [
        "A topic with `durability: 'persistent'` writes its records to the origin private file system (OPFS), batched every 5 ms or 256 records, so a persistent publish resolves a few milliseconds later than a memory one. After a page reload the new bus loads them from disk, and each subscription starts where its `from` says: `committed` reads on after its last commit, `earliest` from what the topic retains. A `memory` topic, the default, starts empty after a reload.",
        'Only one tab’s bus owns the files. In a second tab, or where the browser can’t open them (some private windows), persistent topics run in memory and the kernel emits `bus:durability_degraded`. When the origin’s storage is full, publishes reject with `quota_exceeded`; the kernel reports usage with `bus:quota`.',
      ],
      crash: {
        heading: 'When the bus crashes',
        text: [
          'The bus is supervised like an isolate, with the same heartbeat and restart limit. When it crashes, a new bus worker starts and every running isolate gets a new channel to it. The isolates keep running. What they publish meanwhile waits in each isolate, up to 1,000 unanswered calls, and goes out once the new bus is there.',
          "Persistent topics come back from disk: their subscriptions resume after their last commit, whatever their `from`, with no gap, and re-sent publishes aren’t stored twice. Memory topics are gone: their subscribers get a reset. `useTopic` empties and refills, a plain `ctx.bus.subscribe` gets its `onReset` callback, and an isolate that can’t handle a reset can ask to be restarted instead, with `bus: { onReset: 'restart' }` in its manifest.",
          'If the bus crashes twice while loading, a persisted record is the likely cause. The new bus sets the newest segment of each persistent topic aside (renamed, not deleted), starts from the one before, and the kernel emits `bus:recovered` with what it set aside. After 3 bus restarts within 60 s, the kernel emits `bus:failed`: isolates keep running, and every publish rejects with `bus_unavailable`. A contracts module that fails to load fails the bus with a code, and every isolate with it, with no retry.',
        ],
      },
      code: {
        label: 'A persistent topic and a subscriber',
        topics: 'topics.ts',
        isolate: 'alarms.ts',
      },
    },
    // Sources: isoloop/isoloop README ("Hostile code") and system design §
    // security (same origin, trusted-but-unreliable, the iframe tier);
    // matchTopic (packages/protocol/src/grants.ts); ADR 0010 (isTrusted);
    // ADR 0001 amendment (frozen built-ins in pools); pool-watch.test.ts
    // (packages/host/src/kernel) and freeze.test.ts (packages/protocol/src/topics)
    // for watched values.
    safety: {
      heading: 'Grants and safety',
      threat:
        'Isolates run on your origin, so they share its cookies and storage: an isolate can `fetch` with the origin’s cookies and read its IndexedDB. Isoloop contains unreliable code (a widget that hangs, throws or leaks), not hostile code. For code you don’t trust at all, use a cross-origin iframe.',
      text: [
        'Grants are checked by the bus, on every publish and subscription. A grant is a topic name or a pattern: `*` matches one or more characters, dots included, so `machine.3.*` covers `machine.3.temp.v1`; without `*` the match is exact. Topics under `isoloop.` belong to the kernel. An isolate also needs `navigate: true` to call `ctx.host.navigate`; plain link clicks need no grant, since the host’s router handles them.',
        'Events reach the worker with `isTrusted: false`, so code that checks it must not treat forwarded input as the user’s. A pool freezes the built-ins before its first member loads, so one member can’t patch `Array.prototype` under the others. Values read through a watcher are frozen in a pool too, except some built-in objects, such as a `Map`, `Set`, `Date` or typed array, which a member can still change for the others. The members also share a document and can reach each other’s ports.',
      ],
      link: 'Safety, on the features page',
    },
  },
};

export const examplesPage = {
  title: 'Examples',
  /** <title> and the link preview only (ADR 0006, as amended). */
  searchTitle: 'Live examples: dashboards, workers and pools',
  description:
    'Isoloop examples: Basic, the plant and markets dashboards, the processor, and the large-file editor. Each one runs live, with what it shows, what to try, and its measured results.',
  heading: 'Examples',
  intro:
    'Each example runs live in your browser on the published @isoloop packages. The dashboards and the large-file editor come as native builds and Isoloop builds of the same code, so you can compare them side by side.',
  nav: {
    label: 'Examples',
    previous: 'Previous',
    next: 'Next',
    pager: 'Previous and next',
  },
  links: {
    live: 'Open live',
    source: 'Source',
    results: 'Results',
    architecture: 'Architecture',
  },
  shows: 'What it shows',
  try: 'What to try',
  measurements: 'Measurements',
  findings: 'Findings',
  inProgress: 'Work in progress',
  more: 'The full results, with the method',
  shot: 'a screenshot',
  /**
   * The Pages gap, under the intro (ADR 0002, decision 8, amended 2026-11-21).
   * Source: the built site (only the site's own pages carry the meta CSP) and
   * isoloop()'s header on every `vite preview` response (@isoloop/vite).
   */
  policy: {
    before:
      'On this host the examples run without the security policy: GitHub Pages can’t send headers. In the tests and the comparison runs they run under it, and ',
    link: 'the hosting guide',
    after: ' covers a real deployment.',
  },
  support: 'They need Safari 16.4 or later, or a recent Chrome, Edge or Firefox.',
};

/** /examples/editor/architecture/: the large-file editor's diagrams (apps/editor/architecture). */
export const editorArchitecture = {
  title: 'Large-file editor: what runs on which thread',
  description:
    'Diagrams of the large-file editor: which thread the editor and the engine run on in each of its three builds, and how the Isoloop build starts.',
  heading: 'What runs where in the large-file editor',
  intro:
    'One diagram per build shows which thread the editor, the engine and the file output run on, and what passes between them. A fourth follows the Isoloop build as it starts.',
  // Sources: apps/editor/shell/src/threads.ts and apps/editor/architecture/README.md.
  diagrams: [
    {
      name: 'isoloop',
      link: 'Isoloop',
      text: 'The editor and the engine are isolates, each on a worker of its own, with the bus on a third. Generating a file starts one more worker while it writes.',
    },
    {
      name: 'native',
      link: 'Native',
      text: 'The editor and the engine both run on the main thread. A small worker writes the output to storage.',
    },
    {
      name: 'native-workers',
      link: 'Native + worker',
      text: 'The engine runs in a worker the page starts itself. The editor stays on the main thread.',
    },
    {
      name: 'start-up',
      link: 'How the Isoloop build starts',
      text: 'From the page load to the first progress the engine reports, with notes on what changes when a part runs on the main thread.',
    },
  ] satisfies { name: (typeof EDITOR_DIAGRAMS)[number]; link: string; text: string }[],
  live: 'Open the large-file editor',
  example: 'What it shows, what to try and its measurements',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/** `2026-11-13` as "13 November 2026". */
export function longDate(iso: string): string {
  const [y = '', m = '1', d = '1'] = iso.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? m} ${y}`;
}

/**
 * /benchmarks/ (ADR 0002 and 0005, amended 2026-11-24). Every figure on the page
 * comes from the runs in content/benchmarks.json (build/benchmarks.ts); the
 * sentences here are templates around them, so a new run changes no copy.
 */
export const benchmarksPage = {
  title: 'Benchmarks',
  /** <title> and the link preview only. */
  searchTitle: 'Benchmarks: Isoloop measured against native',
  description:
    'Isoloop measured against native builds of the same dashboard: main-thread time, typing, start-up, recovery, CPU and memory, on one machine, in interleaved rounds.',
  heading: 'Benchmarks',
  lede: 'The plant dashboard, built natively and with Isoloop, measured on one machine in interleaved rounds. Isoloop takes the widgets off the main thread, and it costs CPU, memory and start-up time. The figures below show both. Plain JavaScript work, such as sorts and Maps, is measured on its own further down.',
  /** The label on every figure: what it was measured on. `date` is YYYY-MM-DD, shown as "13 November 2026". */
  measuredOn: (run: {
    name: string;
    version: string;
    date: string;
    cores: number;
    clock: string;
  }) =>
    `Measured on ${run.name} at \`@isoloop/*@${run.version}\`, ${longDate(run.date)}, on ${run.cores} cores fixed at ${run.clock}.`,
  nav: 'On this page',
  sections: {
    found: 'What we found',
    figures: 'The figures',
    history: 'Across versions',
    method: 'How it’s measured',
    features: 'Feature benchmarks',
    js: 'Plain JavaScript work',
    raw: 'Raw results',
  },
  /** The builds, as the runs name them. */
  builds: {
    native: 'Native',
    'native-workers': 'Native + workers',
    'isoloop:one': 'Isoloop one',
    'isoloop:matched': 'Isoloop matched',
  } as Record<string, string>,
  /** A pair's heading: "Isoloop matched against native + workers". */
  pair: (b: string, a: string) => `${b} against ${a.toLowerCase()}`,
  /** After the pair's heading, for the default placement. */
  defaultPlacement: 'the default placement',
  engines: {
    chromium: 'Chromium',
    firefox: 'Firefox',
    webkit: 'WebKit',
  } as Record<string, string>,
  rate: (khz: number) => `${khz} kHz`,
  figures: {
    mainThreadCpuPct: 'Main thread busy',
    rendererCpuPct: 'CPU, all threads',
    typingMedianMs: 'Typing, median',
    firstDataMs: 'First data',
    allWidgetsMs: 'All 72 widgets with data',
    recoveryMs: 'Recovery after a 3 s block',
    rendererPssGcMb: 'Memory after GC',
  },
  found: {
    intro: (engine: string, rate: string) =>
      `${engine} at ${rate}, the heavier load. Each difference is the Isoloop build against the native build shaped like it, round by round.`,
    better: 'Better',
    worse: 'Worse',
    within: 'Within the spread',
    /** The figures' names inside a sentence. */
    figures: {
      mainThreadCpuPct: 'main thread busy',
      rendererCpuPct: 'CPU across all threads',
      typingMedianMs: 'typing',
      firstDataMs: 'first data',
      allWidgetsMs: 'all 72 widgets with data',
      recoveryMs: 'recovery after a 3 s block',
      rendererPssGcMb: 'memory after GC',
    },
    /** One figure in a finding: "typing, 28 ms lower". */
    item: (figure: string, delta: string) => `${figure}, ${delta}`,
    /** A figure whose rounds disagree: "all 72 widgets with data (the rounds ranged from −793 ms to +1.0 s)". */
    range: (figure: string, lo: string, hi: string) =>
      `${figure} (the rounds ranged from ${lo} to ${hi})`,
  },
  figuresNote:
    'Lower is better for every figure. Each chart shows the median of the rounds for the native build in grey and for Isoloop in colour, and the difference in words.',
  /** The fold under each engine's charts. */
  table: {
    summary: 'The table, with each difference’s spread',
    figure: 'Figure',
    load: 'Load',
    delta: 'Δ (B − A)',
    spread: 'Lowest to highest round',
    caption: (b: string, a: string) => `${b} (B) against ${a.toLowerCase()} (A). Lower is better.`,
  },
  /** Under the charts of an engine other than Chromium. */
  timingsOnly: (engine: string) =>
    `${engine} reports the timings only: typing, first data, all widgets and recovery.`,
  history: {
    lede: (engine: string, rate: string) =>
      `Each figure’s difference at each version, ${engine} at ${rate}. A change beyond both runs’ spreads is marked.`,
    changed: 'changed beyond the spread',
    version: 'Version',
  },
  method: {
    machine: 'Machine',
    /** Names the architecture only, never the CPU's brand or model (environment.json keeps it). */
    machineText: (m: {
      arch: 'x64' | 'arm64' | undefined;
      cores: number;
      cpus: string;
      clock: string;
      memoryGb: number;
      os: string;
      node: string;
      image: string;
    }) =>
      `${m.arch ? `An ${m.arch} CPU` : 'A CPU'}, ${m.cores} cores fixed at ${m.clock} (CPUs ${m.cpus.split(',').join(', ')}), ${m.memoryGb} GB, ${m.os}, Node ${m.node}${m.image ? `, in \`${m.image}\`` : ''}. The machine does nothing else during a run.`,
    versions: 'Versions',
    versionsText: (v: { version: string; react: string; playwright: string; browsers: string }) =>
      `\`@isoloop/*@${v.version}\`, React ${v.react}, Playwright ${v.playwright}. Browsers: ${v.browsers}.`,
    rounds: 'Rounds',
    roundsText: (n: number) =>
      `${n} interleaved rounds. Each round runs every build once, one page at a time, so drift on the machine falls on both sides of a pair.`,
    delta: 'The difference',
    deltaText:
      'Δ is the Isoloop build minus its native build within each round, and its median over the rounds, so it can differ from the difference of the two medians. Its spread is the lowest and the highest round. When the rounds disagree on its sign, the chart says “within the spread” and colours it neither better nor worse.',
    page: 'Each page',
    /** The steps on each page, in order. */
    pageSteps: [
      'Load the page and warm up for 6 s.',
      'A 10 s window with no input: main thread busy and all-thread CPU, each as a share of one core.',
      '5 keystrokes into a widget’s filter: typing.',
      'A forced garbage collection in the page and every worker, then its memory (Chromium on Linux).',
      'A 3 s block of one machine’s gauges. Recovery is the time until every affected widget shows data from after the block.',
    ],
    when: 'When',
    whenText:
      'Each minor and major release is measured on plant-bench, a copy of the plant dashboard whose code changes only at a new generation (1.0, 2.0), so the dashboard is the same from one version to the next.',
  },
  features: {
    lede: 'Single features and the other examples, each measured on its own run. Their findings are with each example on ',
    examples: 'the examples page',
    tag: (tag: string) => `measured at ${tag}`,
    /** A run with no tag: the app's commit, and the library's when the run built it. */
    build: (web: string, library?: string) =>
      `measured at isoloop/web ${web}${library ? ` with isoloop/isoloop ${library}` : ''}`,
    results: 'results',
  },
  raw: {
    lede: 'Each run’s summary, its raw figures per page, and the machine and versions it ran on.',
    run: (name: string, version: string, date: string) => `${name} at ${version}, ${date}:`,
    summary: 'the summary',
    results: 'the raw results',
    environment: 'the machine and versions',
    /** js-bench's line: its machine is described in apps/bench/machines.md. */
    machine: 'the machine',
    bench: 'plant-bench, the build each release is measured on',
    /** js-bench's line in the list: "js-bench at 0.1.0, 2026-11-24:". */
    jsBench: 'js-bench, the plain JavaScript work each release is measured on',
  },
  /**
   * "Plain JavaScript work" (ADR 0002, amended 2026-11-24): js-bench's latest
   * minor or major run (build/benchmarks.ts). Every figure is read from its
   * summary.json; the sentences are templates around them.
   */
  js: {
    /** The label. `date` is YYYY-MM-DD, shown as "24 November 2026". */
    measuredOn: (r: {
      version: string;
      date: string;
      browsers: string;
      cores: number | null;
      clock: string | null;
      machine: string;
      machineHref: string;
    }) =>
      `Measured on js-bench at \`@isoloop/*@${r.version}\`, ${longDate(r.date)}, ${r.browsers}, on [${r.machine}](${r.machineHref})${r.cores ? `, ${r.cores} cores` : ''}${r.clock ? ` fixed at ${r.clock}` : ''}.`,
    /** `bench-machine-1` as "bench machine 1". */
    machine: (id: string) => id.replaceAll('-', ' '),
    lede: 'Plain JavaScript work, such as sorts, Maps, Sets, JSON and `structuredClone`, with no components and no DOM. Each workload runs on the main thread, in plain Workers and in three Isoloop placements, and the figure is how many operations it completes per second. Higher is better.',
    /** Under the label when the run has one browser only. */
    oneBrowser: (browser: string) => `This run is ${browser} only.`,
    found: 'What we found',
    /** The placements, as the page names them. */
    placements: {
      'native-main': 'Main thread',
      'native-worker': 'Plain Workers',
      'isoloop-own': 'Isoloop, a worker each',
      'isoloop-one': 'Isoloop, one shared worker',
      'isoloop-balancer': 'Isoloop balancer',
    } as Record<string, string>,
    /** A plain Worker, for one copy. */
    oneWorker: 'Plain Worker',
    tiers: {
      cheap: 'Cheap work',
      regular: 'Regular work',
      heavy: 'Heavy work',
    } as Record<string, string>,
    /** After a tier's name: how long one op takes on the main thread, e.g. "about 1 µs to 5 µs an op". */
    tierTime: (lo: string, hi: string) => `${lo} to ${hi} an operation`,
    workloads: {
      'map-get-set': 'Map get/set',
      'set-add-has-delete': 'Set add/has/delete',
      'array-push-pop-indexof': 'Array push/pop/indexOf',
      'object-read-write': 'Object read/write',
      'small-filter-map': 'Small filter/map/reduce',
      'sort-numbers-10k': 'Sorting 10k numbers',
      'sort-objects-2k': 'Sorting 2k objects',
      'filter-map-reduce-10k': 'Filter/map/reduce on 10k objects',
      'map-build-lookup-10k': 'Building and reading a 10k Map',
      'set-dedupe-groupby-10k': 'Dedupe and group 10k',
      'json-roundtrip-50kb': 'JSON round trip, 50 KB',
      'sort-numbers-1m': 'Sorting 1M numbers',
      'sort-typed-1m': 'Sorting a 1M Float64Array',
      'sort-objects-200k': 'Sorting 200k objects',
      'map-insert-iterate-1m': '1M Map inserts',
      'structured-clone-5mb': '`structuredClone` of 5 MB',
      'matmul-300': '300×300 matrix multiply',
    } as Record<string, string>,
    /** "Map get/set: 2,429,644 against 2,430,537". */
    against: (name: string, value: string, base: string) => `${name}: ${value} against ${base}`,
    /** The findings, each from the run's figures. */
    findings: {
      oneCopy: (same: number, total: number) =>
        `**One copy runs at about the same speed wherever it runs.** On ${same} of ${total} workloads, the main thread, a plain Worker and Isoloop are within 5% of each other.`,
      oneCopyOther: 'The others (main thread, plain Worker, Isoloop)',
      fourOwn: (same: number, total: number, lo: string, hi: string) =>
        `**Four copies, a worker each: Isoloop does what plain Workers do.** Within 2% on ${same} of ${total} workloads. That’s ${lo} to ${hi} times the main thread, which runs the copies one at a time.`,
      fourOwnOther: 'The others (Isoloop against plain Workers)',
      fourOne: (same: number, total: number) =>
        `**All four copies in one Isoloop worker do about what the main thread does.** Both have one core: within 5% on ${same} of ${total} workloads.`,
      fourOneOther: 'The others (one shared worker against the main thread)',
      balancer: (lo: string, hi: string, same: number, total: number, moves: string) =>
        `**The balancer gets ${lo} to ${hi} of plain Workers on ${same} of ${total} workloads.** It measures every copy first and moves it, and a typical run makes ${moves} moves inside the window.`,
      balancerOther: 'The others (the balancer against plain Workers)',
      timer: (main1: string, main4: string, mainMax: string, off: string) =>
        `**The page stays responsive while the work is off the main thread.** The page’s 100 ms timer fires late by ${off} or less (p95) in plain Workers and in every Isoloop placement. With the work on the main thread, it’s about ${main1} late with one copy, ${main4} with four, and up to ${mainMax} with heavy work.`,
      notMeasured:
        'Not measured here: start-up time, memory per worker and the cost of the bus. These figures are throughput only.',
    },
    /** A difference as a share: "19% fewer", "66% more". */
    share: (pct: number) => `${Math.abs(pct)}% ${pct < 0 ? 'fewer' : 'more'}`,
    /** An open cost, with its issue (decision 14). Shown while the workload still differs. */
    openCost: {
      workload: 'structured-clone-5mb',
      issue: 'https://github.com/isoloop/isoloop/issues/441',
      text: (one: string, oneBase: string, four: string, fourBase: string) =>
        `**One open cost: \`structuredClone\` of a 5 MB object is slower in an Isoloop worker.** With one copy, Isoloop does ${one} operations per second against ${oneBase} in a plain Worker; with four, ${four} against ${fourBase}. The cause isn’t measured yet.`,
      link: 'The issue tracks it',
    },
    charts: {
      heading: 'Four copies at once',
      note: 'Four copies of each workload at once, each in its own worker. Each chart shows plain Workers in grey and Isoloop, a worker each, in colour: the median of the rounds, in operations per second. Higher is better. A difference inside both sides’ lowest-to-highest range reads “within the spread”.',
    },
    tables: {
      all: 'All five placements, four copies at once',
      allCaption:
        'Operations per second, four copies at once, the median of the rounds. The balancer’s moves are per round.',
      workload: 'Workload',
      moves: 'Balancer moves',
      oneCopy: 'One copy',
      oneCopyNote:
        'One copy of each workload: the main thread, a plain Worker and Isoloop. With one copy, Isoloop’s placements are the same, and the balancer has nothing to place.',
      oneCopyCaption: 'Operations per second, one copy, the median of the rounds.',
      timer: 'How late the page’s timer fires',
      timerNote:
        'The page runs a 100 ms timer during each measurement and records how late it fires, p95. That’s the cost to the page, which the operation count alone doesn’t show.',
      timerCaption:
        'The p95 lateness of the page’s 100 ms timer, the median of the rounds, across the workloads.',
      placement: 'Placement',
      typical: (n: number) => `${n === 1 ? 'One copy' : 'Four copies'}, typical`,
      highest: (n: number) => `${n === 1 ? 'One copy' : 'Four copies'}, highest`,
      none: '–',
    },
    scenario: {
      heading: 'The balancer scenario',
      text: (own: string, ownWorkers: string, bal: string, balWorkers: string, fewer: string) =>
        `Two heavy copies and six cheap ones at once. Summed over the copies, a worker each does ${own} operations per second on ${ownWorkers} workers, and the balancer does ${bal} on ${balWorkers} workers, ${fewer}.`,
      fold: 'The scenario, copy by copy',
      caption:
        'Operations per second per copy, the median of the rounds, then the workers in use and the page timer’s p95 lateness.',
      copy: 'Copy',
      total: 'All copies, summed',
      workers: 'Workers',
      lateness: 'Timer lateness, p95',
    },
    method: {
      heading: 'How it’s measured',
      items: [
        [
          'Each measurement',
          'The copies start together and share one clock window: a 10 s warm-up (30 s for the balancer, so it can place the copies), then 60 s counted. The scenario warms up for 30 s and counts 120 s.',
        ],
        [
          'Operations',
          'Each operation is deterministic from a seed and returns a number the engine can’t drop. Operations run in batches of about 1 ms, in slices of about 50 ms, and every event loop keeps turning between slices. Every placement uses the same batch sizes.',
        ],
      ] as [string, string][],
      placementsLabel: 'Placements',
      placementsText: (maxWorkers: number) =>
        `The main thread runs the copies interleaved, slice by slice. Plain Workers are one module Worker per copy, with no Isoloop. Isoloop runs one isolate per copy: each in its own worker (the default), all in one worker, or placed by the balancer with up to ${maxWorkers} workers.`,
      rounds: (n: number) =>
        `${n} interleaved rounds, each running every workload’s placements in an order rotated per round. A figure is the median of the rounds.`,
      roundsLabel: 'Rounds',
      when: 'When',
      whenText:
        'js-bench runs before every minor and major release, never for a patch, as the release’s comparison with the one before. This page shows the latest of those, the same version as plant-bench’s figures.',
    },
  },
};

export const changelogPage = {
  title: 'Changelog',
  description: 'What changed in each Isoloop package, release by release.',
  heading: 'Changelog',
  lede: 'What changed in each package, release by release. The packages share one version, so they’re released together. The previews before a release are folded under it.',
  nav: 'Changelog',
  packages: 'Packages',
  unreleased: 'Not released yet.',
  /** The pill after a package that ships a command, such as `isoloop`. */
  cli: 'CLI',
  /** The fold under a package's releases, followed by "<oldest> to <newest>". */
  previews: 'Previews',
  /** Changesets' kind headings ("Minor Changes") as labels. */
  kind: (k: string): string => k.replace(/ Changes$/, ' changes'),
};

/** /docs/ and each docs page (src/pages/doc.tsx). The guides' own text comes from the library. */
export const docsPage = {
  title: 'Docs',
  /** <title> and the link preview only (ADR 0006, as amended). */
  searchTitle: 'Docs: isolate TypeScript apps in Web Workers',
  description:
    'How to build with Isoloop: getting started, the guides for each part, and the reference.',
  heading: 'Docs',
  lede: 'How to build with Isoloop, section by section.',
  docs: 'Docs',
  nav: 'Docs',
  onThisPage: 'On this page',
  previous: 'Previous',
  next: 'Next',
  /** The code blocks' button once it has copied (src/demos/copy.ts); "Copy" is in the markup (build/docs/render.ts). */
  copied: 'Copied',
  /**
   * The docs for agents, on /docs/ (build/docs/llms.ts writes /llms.txt, the
   * llmstxt.org index; /llms-full.txt, every guide in nav order; and each
   * page's /docs/<slug>.md, the guide as fetched at the pin).
   */
  agents: {
    lead: 'For AI agents: these docs as plain text,',
    index: 'llms.txt',
    indexNote: '(an index),',
    full: 'llms-full.txt',
    fullNote: '(everything) and each page as Markdown.',
  },
  /** On a guide or an API page, its own Markdown copy (/docs/<slug>.md). */
  markdown: 'View as Markdown',
  /** The search at the top of the docs' sidebar (src/demos/search.ts, /docs/search.json). */
  search: {
    label: 'Search the docs',
    placeholder: 'Search docs',
    results: 'Search results',
    /** Followed by the query in quotes. */
    empty: 'No results for',
    /** The key that focuses it, shown beside it. */
    key: '/',
  },
};

export const notFound = {
  title: 'Not found',
  description: 'This page doesn’t exist.',
  heading: 'This page doesn’t exist',
  text: 'It may have moved. Try one of these:',
};

/** Status marks next to a name (src/pages/pill.tsx). */
export const marks = {
  experimental: 'Experimental',
};

const INSTALL_RULES =
  'On 0.x a minor release may contain breaking changes and a patch doesn’t; the parts marked experimental may change in any minor.';

/** `0.2` from `0.2.0` or `0.2.0-next.1`. */
function minorOf(version: string): string {
  const m = /^(\d+)\.(\d+)\./.exec(version);
  if (!m) throw new Error(`install: not a version: ${version}`);
  return `${m[1]}.${m[2]}`;
}

/** A preview is `x.y.z-next.N`, published under npm's `next` tag. */
function isPreviewVersion(version: string): boolean {
  return /-next\.\d+$/.test(version);
}

/** The install section's line: a release is out, a preview names its version. */
export function installLabel(version: string): string {
  const minor = minorOf(version);
  return isPreviewVersion(version)
    ? `Isoloop ${minor} is in preview (${version}): the next release, published under npm’s next tag. ${INSTALL_RULES}`
    : `Isoloop ${minor} is out. ${INSTALL_RULES}`;
}

/** The install commands; on a preview every `@isoloop/*` package is taken at `@next`. */
export function installCommand(version: string): string {
  const at = isPreviewVersion(version) ? '@next' : '';
  const pkg = (name: string): string => `@isoloop/${name}${at}`;
  return [
    `pnpm add ${pkg('host')} ${pkg('runtime')} ${pkg('bus')}`,
    '# the topics’ schemas (zod here; any Standard Schema library works):',
    'pnpm add zod',
    `pnpm add -D ${pkg('vite')}`,
    '# for React or Preact isolates:',
    `pnpm add ${pkg('react')}   # or ${pkg('preact')}`,
    '# for automatic placement (experimental):',
    `pnpm add ${pkg('balancer')}`,
    '# for tools a browser agent can call (experimental):',
    `pnpm add ${pkg('webmcp')}`,
    '# for the devtools panel (experimental):',
    `pnpm add ${pkg('devtools')}`,
  ].join('\n');
}
