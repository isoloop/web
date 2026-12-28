// The open file and the query, published again after the bus worker crashes
// (isoloop/web#517). Their topics are kept in memory, so the new bus starts
// without them, and an engine that restarts later would find neither. The
// engine ignores a file or a plan it already has, and publishes its own topics
// again itself (../../engine/src/remote/start.ts).
//
// The newest goes out, never one it replaced. The page publishes both on
// `bus:crash`, so they wait for the new bus after what the kernel sends it
// again and before anything the page publishes while no bus runs, and the new
// bus takes them before it hears from any isolate. So a query the editor's
// isolate sends meanwhile, or a file from the generator, comes after them. The
// page's own publishes, a file it opens or the query of an editor on the main
// thread, are known from when they're sent: one the crashed bus never answered
// goes out again by itself, and an older one must not follow it.
//
// This order is how `@isoloop/host` 0.3.0-next.5 is built, not something its
// guide promises. `e2e/bus-crash.spec.ts` fails if a change lets an older file
// or query reach the new bus last.
import type { OutputOf } from '@isoloop/bus';
import { CURRENT, fileOpened, query } from 'editor-contracts';
import type { KernelBus } from 'editor-contracts/bus';

/** What this needs of the kernel. */
export type AgainKernel = Pick<KernelBus, 'subscribe' | 'publish' | 'on'>;

/** The newest value of a topic. */
interface Newest<T> {
  /** The last one the bus delivered. */
  heard?: T;
  /** One the page sent since, until the bus delivers it or refuses it. */
  sent?: T;
}

const failed = (e: unknown): void =>
  console.error('The open file and the query weren’t published again:', e);

/**
 * Watches `file.opened` and `query` on `kernel`, and publishes the newest of
 * each again when the bus worker crashes. Made before the parts start, so no
 * record is missed.
 * @returns `kernel.publish`, for everything in the page that publishes either topic.
 */
export function publishAgain(kernel: AgainKernel): KernelBus['publish'] {
  const file: Newest<OutputOf<typeof fileOpened>> = {};
  const plan: Newest<OutputOf<typeof query>> = {};
  kernel.subscribe(
    fileOpened,
    ({ value }) => {
      file.heard = value;
      if (file.sent?.id === value.id) delete file.sent;
    },
    { from: 'earliest' },
  );
  kernel.subscribe(
    query,
    ({ value }) => {
      plan.heard = value;
      if (plan.sent?.planId === value.planId) delete plan.sent;
    },
    { from: 'earliest' },
  );
  kernel.on('bus:crash', () => {
    // The plan first: an engine that is starting just then usually gets it
    // before the file. When it doesn't, the plan restarts the output, as a
    // typed query does.
    const newestPlan = plan.sent ?? plan.heard;
    if (newestPlan) kernel.publish(query, newestPlan, { key: CURRENT }).catch(failed);
    const newestFile = file.sent ?? file.heard;
    if (newestFile) kernel.publish(fileOpened, newestFile).catch(failed);
  });
  return async (topic, value, opts) => {
    const newest: Newest<unknown> | undefined =
      topic.name === fileOpened.name ? file : topic.name === query.name ? plan : undefined;
    if (newest) newest.sent = value;
    try {
      await kernel.publish(topic, value, opts);
    } catch (e) {
      // Refused: the one before it is still the newest.
      if (newest?.sent === value) delete newest.sent;
      throw e;
    }
  };
}
