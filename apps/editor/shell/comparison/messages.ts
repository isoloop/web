// Counts the messages each thread posts, by type (after the markets probe in
// comparison/m8-watch). Test side only: every script the page and its workers
// load gets a short prelude in front, which wraps `postMessage` once per
// thread. Its cost is why these pages give no times.
import type { BrowserContext, Page, Worker } from '@playwright/test';

/** The topic the two readers read, `parse.stats` in editor-contracts. */
export const STATS_TOPIC = 'parse.stats.v1';

/** What reached the readers of {@link STATS_TOPIC}. */
export interface Received {
  messages: number;
  /** Records in the `deliver` messages, or values in the `view` messages. */
  values: number;
  /** Records a reader that fell behind was told it had missed. */
  missed: number;
}

export interface Counts {
  total: number;
  /** By the message's `t`, the bus's own field; `other` without one. */
  byType: Record<string, number>;
  /** What the bus sent the topic's readers: plain subscriptions get `deliver`, watchers get `view`. */
  stats: Received;
}

/** The script put in front of every other. A gap's two ends are both missed records. */
export const PRELUDE = `;(()=>{const g=globalThis;if(g.compareCounts)return;const c=g.compareCounts={total:0,byType:{},stats:{messages:0,values:0,missed:0}};
const n=(m)=>{c.total++;const t=m&&typeof m==='object'&&typeof m.t==='string'?m.t:'other';c.byType[t]=(c.byType[t]||0)+1;
const p=m&&m.p;if((t==='deliver'||t==='view')&&p&&p.topic==='${STATS_TOPIC}'){const s=c.stats;s.messages++;s.values+=(p.records||p.values).length;if(p.gap)s.missed+=p.gap.to-p.gap.from+1;}};
const w=(o)=>{if(!o||!o.postMessage)return;const f=o.postMessage;o.postMessage=function(m,...r){n(m);return f.call(this,m,...r);};};
if(g.MessagePort)w(g.MessagePort.prototype);
if(g.Worker)w(g.Worker.prototype);
if(typeof g.WorkerGlobalScope!=='undefined'&&typeof g.postMessage==='function'){const f=g.postMessage.bind(g);g.postMessage=(m,...r)=>{n(m);return f(m,...r);};}
})();\n`;

/** Serves every script of the context with the counting prelude. */
export async function countMessages(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => /\.m?js$/.test(url.pathname),
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: PRELUDE + (await response.text()) });
    },
  );
}

/** Runs in the thread: what its prelude has counted, as JSON. */
const counted = (): string | undefined => {
  const c: unknown = Reflect.get(globalThis, 'compareCounts');
  return c === undefined ? undefined : JSON.stringify(c);
};

async function readOne(thread: Page | Worker): Promise<Counts | undefined> {
  try {
    // The two types' `evaluate` don't add up to one signature.
    const json = await ('goto' in thread ? thread.evaluate(counted) : thread.evaluate(counted));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the prelude's own object
    return json === undefined ? undefined : (JSON.parse(json) as Counts);
  } catch {
    // The worker ended meanwhile.
    return undefined;
  }
}

/** Counts, with how many threads gave them, and how many the page has. */
export type ThreadCounts = Counts & { threads: number; of: number };

/** What every thread has posted so far. */
export async function readCounts(page: Page): Promise<ThreadCounts> {
  const all = await Promise.all([readOne(page), ...page.workers().map(readOne)]);
  const byType: Record<string, number> = {};
  const stats: Received = { messages: 0, values: 0, missed: 0 };
  const out = { total: 0, byType, stats, threads: 0, of: all.length };
  for (const c of all) {
    if (!c) continue;
    out.threads += 1;
    out.total += c.total;
    stats.messages += c.stats.messages;
    stats.values += c.stats.values;
    stats.missed += c.stats.missed;
    for (const [t, n] of Object.entries(c.byType)) out.byType[t] = (out.byType[t] ?? 0) + n;
  }
  return out;
}

/** The messages posted between two readings. */
export function countsBetween(before: Counts, after: Counts): Counts {
  const byType: Record<string, number> = {};
  for (const [t, n] of Object.entries(after.byType)) {
    const d = n - (before.byType[t] ?? 0);
    if (d > 0) byType[t] = d;
  }
  return {
    total: after.total - before.total,
    byType,
    stats: {
      messages: after.stats.messages - before.stats.messages,
      values: after.stats.values - before.stats.values,
      missed: after.stats.missed - before.stats.missed,
    },
  };
}
