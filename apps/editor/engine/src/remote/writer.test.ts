import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { OutputLostError } from '../ts/output.ts';
import { fakeDirectory, fakeWriterPort } from './writer.fake.ts';
import { writerClient, writerOutput, type WriterPort } from './writer.ts';

const decoded = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);

describe('the writer worker (decision 80)', () => {
  it('takes a real Worker as its port, as the shell passes one', () => {
    expectTypeOf<Worker>().toExtend<WriterPort>();
  });

  it('writes the output to a file in its directory, and pages it back', async () => {
    const dir = fakeDirectory();
    const client = writerClient(fakeWriterPort(dir));
    const store = await client.openOutput('f/1');
    await store.append(['{"a":1}', '{"a":2}']);
    await store.append(['{"a":3}']);
    expect(store.total).toBe(3);
    expect(store.full).toBe(false);
    expect(decoded(dir.files.get('f%2F1.ndjson'))).toBe('{"a":1}\n{"a":2}\n{"a":3}\n');
    expect(await store.page(1, 2)).toEqual({ lines: ['{"a":2}', '{"a":3}'], cut: [] });
    await store.clear();
    expect(store.total).toBe(0);
    expect(decoded(dir.files.get('f%2F1.ndjson'))).toBe('');
    await store.close();
    expect(dir.files.has('f%2F1.ndjson')).toBe(false);
  });

  it('runs one call at a time, so two never hold a sync access handle at once', async () => {
    const dir = fakeDirectory();
    const store = await writerClient(fakeWriterPort(dir)).openOutput('f1');
    await Promise.all([store.append(['1']), store.append(['2']), store.page(0, 1)]);
    expect(dir.mostOpen).toBe(1);
    expect(decoded(dir.files.get('f1.ndjson'))).toBe('1\n2\n');
  });

  it('gives back another tab’s hold as the DOMException it was (decision 30)', async () => {
    const dir = fakeDirectory();
    dir.refuse = () => new DOMException('taken', 'NoModificationAllowedError');
    // The first open tries a held file again for about 5 s.
    vi.useFakeTimers();
    let error: unknown;
    try {
      const opening = writerClient(fakeWriterPort(dir))
        .openOutput('f1')
        .catch((e: unknown) => e);
      await vi.runAllTimersAsync();
      error = await opening;
    } finally {
      vi.useRealTimers();
    }
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'NoModificationAllowedError', message: 'taken' });
  });

  it('gives back a full quota as QuotaExceededError (decision 78)', async () => {
    const dir = fakeDirectory();
    dir.room = 4;
    const store = await writerClient(fakeWriterPort(dir)).openOutput('f1');
    const error = await store.append(['{"a":1}']).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'QuotaExceededError' });
  });

  it('keeps an error that isn’t a DOMException an Error', async () => {
    const dir = fakeDirectory();
    dir.refuse = () => new TypeError('odd');
    const error = await writerClient(fakeWriterPort(dir))
      .openOutput('f1')
      .catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'TypeError', message: 'odd' });
  });

  it('keeps the output in memory on the main thread where the worker has no OPFS (decision 28)', async () => {
    const port = fakeWriterPort(undefined);
    const store = await writerClient(port).openOutput('f1');
    port.terminate();
    // No call reaches the ended worker: the store is in memory.
    await store.append(['x', 'y']);
    expect(await store.page(0, 2)).toEqual({ lines: ['x', 'y'], cut: [] });
  });

  it('fails every call, waiting or new, once the worker fails', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    const store = await client.openOutput('f1');
    port.fail('its script failed to load');
    await expect(store.append(['x'])).rejects.toThrow('its script failed to load');
    await expect(client.openOutput('f2')).rejects.toThrow('its script failed to load');
  });

  it('ends the worker when it fails while ending, with calls still waiting', async () => {
    const port = fakeWriterPort(fakeDirectory(), { loadFails: true });
    const client = writerClient(port);
    const opening = client.openOutput('a').catch((e: unknown) => e);
    client.terminate();
    expect(port.terminated).toBe(false);
    await opening;
    expect(port.terminated).toBe(true);
    expect(client.failed).toBe(true);
  });

  it('closes a store at once once its worker has failed, so the next file can open', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    const store = await client.openOutput('f1');
    port.fail('the worker crashed');
    await expect(store.close()).resolves.toBeUndefined();
  });

  it('fails every call once the worker ends with no error event', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    const store = await client.openOutput('f1');
    await store.append(['x']);
    expect(client.failed).toBe(false);
    port.end();
    await expect(store.page(0, 1)).rejects.toThrow(OutputLostError);
    expect(client.failed).toBe(true);
    await expect(store.page(0, 1)).rejects.toThrow('the output writer ended');
    expect(client.unclosed).toEqual(['f1']);
  });

  it('keeps the error a worker stopped on when it ends after it', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    const store = await client.openOutput('f1');
    port.fail('out of memory');
    port.end();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await expect(store.page(0, 1)).rejects.toThrow('the output writer stopped: out of memory');
  });

  it('doesn’t count a worker it ended itself as failed', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    await client.openOutput('f1');
    client.terminate();
    expect(port.terminated).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(client.failed).toBe(false);
  });

  it('removes a failed writer’s output file through the next writer', async () => {
    const dir = fakeDirectory();
    const port = fakeWriterPort(dir);
    const first = writerClient(port);
    const store = await first.openOutput('old');
    await store.append(['{"a":1}']);
    port.fail('crashed');
    await store.close();
    expect(first.unclosed).toEqual(['old']);
    expect([...dir.files.keys()]).toEqual(['old.ndjson']);
    await writerClient(fakeWriterPort(dir)).removeOutput('old');
    await vi.waitFor(() => expect([...dir.files.keys()]).toEqual([]));
  });

  it('counts a store closed in the worker as closed', async () => {
    const client = writerClient(fakeWriterPort(fakeDirectory()));
    const store = await client.openOutput('a');
    await store.close();
    expect(client.unclosed).toEqual([]);
  });

  it('leaves a file another tab holds, as another open does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dir = fakeDirectory();
    await (await writerClient(fakeWriterPort(dir)).openOutput('held')).append(['x']);
    dir.holdsRemove = () => new DOMException('taken', 'NoModificationAllowedError');
    vi.useFakeTimers();
    try {
      await writerClient(fakeWriterPort(dir)).removeOutput('held');
      await vi.runAllTimersAsync();
      expect([...dir.files.keys()]).toEqual(['held.ndjson']);
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it('ends the worker once the calls sent are answered', async () => {
    const port = fakeWriterPort(fakeDirectory());
    const client = writerClient(port);
    const store = await client.openOutput('f1');
    const closing = store.close();
    client.terminate();
    expect(port.terminated).toBe(false);
    await closing;
    expect(port.terminated).toBe(true);
    await expect(client.openOutput('f2')).rejects.toThrow('ended');
  });
  it('tries a removal again while the dead worker’s handle still holds the file', async () => {
    const dir = fakeDirectory();
    await (await writerClient(fakeWriterPort(dir)).openOutput('late')).append(['x']);
    dir.heldRemovals = 1;
    vi.useFakeTimers();
    try {
      await writerClient(fakeWriterPort(dir)).removeOutput('late');
      await vi.runAllTimersAsync();
      expect(dir.heldRemovals).toBe(0);
      expect([...dir.files.keys()]).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries a removal again when it fails with InvalidStateError, the other name for a held file', async () => {
    const dir = fakeDirectory();
    await (await writerClient(fakeWriterPort(dir)).openOutput('late')).append(['x']);
    // Held for the first try only.
    dir.holdsRemove = () => {
      dir.holdsRemove = undefined;
      return new DOMException('still held', 'InvalidStateError');
    };
    vi.useFakeTimers();
    try {
      await writerClient(fakeWriterPort(dir)).removeOutput('late');
      await vi.runAllTimersAsync();
      expect(dir.holdsRemove).toBeUndefined();
      expect([...dir.files.keys()]).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets an open the worker refused, which left no file of this tab’s', async () => {
    const dir = fakeDirectory();
    dir.refuse = () => new DOMException('taken', 'NoModificationAllowedError');
    const client = writerClient(fakeWriterPort(dir));
    vi.useFakeTimers();
    try {
      const opening = expect(client.openOutput('refused')).rejects.toMatchObject({
        name: 'NoModificationAllowedError',
      });
      await vi.runAllTimersAsync();
      await opening;
    } finally {
      vi.useRealTimers();
    }
    expect(client.unclosed).toEqual([]);
  });

  it('keeps an open the worker died on, since it may have made the file', async () => {
    const client = writerClient(fakeWriterPort(fakeDirectory(), { crashAfter: 0 }));
    await expect(client.openOutput('lost')).rejects.toThrow('the writer crashed');
    expect(client.unclosed).toEqual(['lost']);
  });
});

describe('writer workers in turn, as the main-thread engine starts them (decision 80)', () => {
  it('removes a crashed worker’s output through the first worker that works, past one that failed to load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const dir = fakeDirectory();
    // Writer 1 crashes on its second call; writer 2 can't load the engine remote; writer 3 works.
    const ports = [
      fakeWriterPort(dir, { crashAfter: 1 }),
      fakeWriterPort(dir, { loadFails: true }),
      fakeWriterPort(dir),
    ];
    let started = 0;
    const output = writerOutput(() => {
      const port = ports[started] ?? expect.fail('a fourth writer');
      started += 1;
      return port;
    });
    try {
      const first = await output.openOutput('a');
      await expect(first.append(['{"a":1}'])).rejects.toThrow('the writer crashed');
      await first.close();
      expect([...dir.files.keys()]).toEqual(['a.ndjson']);
      await expect(output.openOutput('b')).rejects.toThrow('did not load');
      const third = await output.openOutput('c');
      await third.append(['{"c":1}']);
      expect(started).toBe(3);
      await vi.waitFor(() => expect([...dir.files.keys()]).toEqual(['c.ndjson']));
    } finally {
      warn.mockRestore();
    }
  });

  it('starts its first worker at once, so it loads while the page does', () => {
    let started = 0;
    writerOutput(() => {
      started += 1;
      return fakeWriterPort(fakeDirectory());
    });
    expect(started).toBe(1);
  });
});
