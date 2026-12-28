import { CURRENT, fileOpened, query } from 'editor-contracts';
import { describe, expect, it, vi } from 'vitest';
import { publishAgain, type AgainKernel } from './publish-again.ts';

type Sent = { topic: string; value: unknown; key?: string };
type Call = Sent & { settle: (error?: Error) => void };

const file = (id: string) => ({ id, name: `${id}.ndjson`, size: 1, file: new Blob(['x']) });
const plan = (planId: string) => ({ map: ['n'], planId, text: '| fields n' });
const idOf = ({ value }: Sent): unknown =>
  Reflect.get(Object(value), 'planId') ?? Reflect.get(Object(value), 'id');

/**
 * A kernel and its bus, with the order `@isoloop/host` keeps. A crash loses
 * every record. What the page published and the bus never answered goes to
 * the next bus first, then what the page publishes while no bus runs, from
 * `bus:crash` on, and then what the isolates send.
 */
function fakeKernel() {
  const subs: { topic: string; fn: (r: { value: unknown }) => void }[] = [];
  const crashes: (() => void)[] = [];
  let up = true;
  let log: Sent[] = [];
  let unanswered: Call[] = [];
  /** The bus takes a record, and its readers hear it unless `heard` is false. */
  const take = (record: Sent, heard = true): void => {
    log.push(record);
    if (heard) for (const s of subs) if (s.topic === record.topic) s.fn(record);
  };
  const kernel = {
    subscribe(topic: { name: string }, fn: (r: { value: unknown }) => void, opts?: unknown) {
      expect(opts).toEqual({ from: 'earliest' });
      subs.push({ topic: topic.name, fn });
      return () => {};
    },
    publish: (topic: { name: string }, value: unknown, opts?: { key?: string }) =>
      new Promise<void>((resolve, reject) => {
        const call: Call = {
          topic: topic.name,
          value,
          ...opts,
          settle: (error) => {
            unanswered = unanswered.filter((c) => c !== call);
            if (error) reject(error);
            else resolve();
          },
        };
        unanswered.push(call);
      }),
    on(event: string, fn: () => void) {
      expect(event).toBe('bus:crash');
      crashes.push(fn);
      return () => {};
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fake has the calls it makes
    kernel: kernel as unknown as AgainKernel,
    /** The bus takes and answers all the page has published; `heard` false: the page hasn't heard them yet. */
    answer(heard = true) {
      expect(up).toBe(true);
      for (const { settle, ...record } of unanswered) {
        take(record, heard);
        settle();
      }
    },
    /** The bus refuses all the page has published. */
    refuse() {
      for (const { settle } of unanswered) settle(new Error('bus_unavailable'));
    },
    isolate: (topic: { name: string }, value: unknown) => take({ topic: topic.name, value }),
    crash() {
      up = false;
      log = [];
      for (const fn of crashes) fn();
    },
    /** The new bus runs, and takes what waited for it. */
    restart() {
      up = true;
      this.answer();
    },
    ids: (topic: { name: string }) => log.filter((r) => r.topic === topic.name).map(idOf),
    log: () => log,
  };
}

describe('publishAgain (isoloop/web#517)', () => {
  it('publishes the plan, then the file, once each, as they were', async () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    const opened = file('f1');
    void publish(fileOpened, opened);
    k.answer();
    k.isolate(query, plan('p1'));
    k.crash();
    k.restart();
    expect(k.log()).toEqual([
      { topic: query.name, value: plan('p1'), key: CURRENT },
      { topic: fileOpened.name, value: opened },
    ]);
    // The same file object, so its handle.
    expect(k.log()[1]?.value).toBe(opened);
  });

  it('publishes nothing with no file and no query, and only the one there is', () => {
    const k = fakeKernel();
    publishAgain(k.kernel);
    k.crash();
    k.restart();
    expect(k.log()).toEqual([]);
    k.isolate(query, plan('p1'));
    k.crash();
    k.restart();
    expect(k.log().map(idOf)).toEqual(['p1']);
  });

  it('publishes a generator’s file, heard from the bus, and the newest of several', () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    k.answer();
    k.isolate(fileOpened, file('g2'));
    k.isolate(query, plan('p1'));
    k.isolate(query, plan('p2'));
    k.crash();
    k.restart();
    expect(k.ids(fileOpened)).toEqual(['g2']);
    expect(k.ids(query)).toEqual(['p2']);
  });

  it('leaves a file opened and a query sent while the bus is down as the newest', () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    void publish(query, plan('p1'), { key: CURRENT });
    k.answer();
    k.crash();
    void publish(fileOpened, file('f2'));
    void publish(query, plan('p2'), { key: CURRENT });
    k.restart();
    expect(k.ids(fileOpened)).toEqual(['f1', 'f2']);
    expect(k.ids(query)).toEqual(['p1', 'p2']);
    // The next crash knows only the newer ones.
    k.crash();
    k.restart();
    expect(k.ids(fileOpened)).toEqual(['f2']);
    expect(k.ids(query)).toEqual(['p2']);
  });

  it('never follows a publish the crashed bus didn’t answer with an older one', () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    void publish(query, plan('p1'), { key: CURRENT });
    k.answer();
    void publish(fileOpened, file('f2'));
    // An editor on the main thread publishes its query in the page too.
    void publish(query, plan('p2'), { key: CURRENT });
    k.crash();
    k.restart();
    expect(new Set(k.ids(fileOpened))).toEqual(new Set(['f2']));
    expect(new Set(k.ids(query))).toEqual(new Set(['p2']));
  });

  it('knows a file the bus answered that the page hasn’t heard yet', () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    k.answer();
    void publish(fileOpened, file('f2'));
    k.answer(false);
    k.crash();
    k.restart();
    expect(k.ids(fileOpened)).toEqual(['f2']);
  });

  it('goes back to the file before when the bus refuses one, and says so to the caller', async () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    k.answer();
    const refused = publish(fileOpened, file('f2'));
    k.refuse();
    await expect(refused).rejects.toThrow('bus_unavailable');
    k.crash();
    k.restart();
    expect(k.ids(fileOpened)).toEqual(['f1']);
  });

  it('gets the file across two crashes in a row, the second before the bus answered', () => {
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    k.answer();
    k.crash();
    k.crash();
    k.restart();
    expect(new Set(k.ids(fileOpened))).toEqual(new Set(['f1']));
  });

  it('passes other topics through, and logs what a bus down for good refuses', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const k = fakeKernel();
    const publish = publishAgain(k.kernel);
    void publish(fileOpened, file('f1'));
    void publish({ ...query, name: 'other.v1' }, plan('x'));
    k.answer();
    k.crash();
    k.refuse();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
