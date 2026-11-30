// Spike topics. The bus worker imports this module by URL; the host imports it for `contracts.list`.
import { contracts, topic } from '@isoloop/bus';
import { z } from 'zod';

/** A file handed to the engine: a `File` (a handle, not a copy) and/or an OPFS path. */
export const fileOpened = topic('file.opened.v1', {
  schema: z.object({
    id: z.string(),
    name: z.string(),
    size: z.number(),
    path: z.string().optional(),
    file: z.instanceof(Blob).optional(),
  }),
  retention: { kind: 'last-n', n: 10 },
});

/** The same, on a persistent topic: does a `File` pass the bus's disk codec? */
export const fileOpenedDisk = topic('file.opened.disk.v1', {
  schema: z.object({ id: z.string(), file: z.instanceof(Blob) }),
  retention: { kind: 'last-n', n: 10 },
  durability: 'persistent',
});

/** Commands to the engine and the generator, one answer each. */
export const cmd = topic('spike.cmd.v1', {
  schema: z.object({ to: z.enum(['engine', 'gen']), op: z.string(), args: z.record(z.string(), z.unknown()) }),
  reply: z.unknown(),
  retention: { kind: 'last-n', n: 200 },
});

/** Pages of the parsed file, as the viewer would ask for them. */
export const page = topic('results.page.v1', {
  schema: z.object({ from: z.number().int().nonnegative(), count: z.number().int().positive().max(2000) }),
  reply: z.object({ from: z.number(), lines: z.array(z.string()), serveMs: z.number() }),
  retention: { kind: 'last-n', n: 1000 },
});

/** The engine's progress while it parses. */
export const progress = topic('parse.progress.v1', {
  schema: z.object({ bytes: z.number(), lines: z.number(), ms: z.number(), done: z.boolean() }),
  retention: { kind: 'last-n', n: 50 },
});

export default contracts(fileOpened, fileOpenedDisk, cmd, page, progress);
