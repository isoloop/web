import { parseProgress } from 'editor-contracts';
import type { EditorBus } from 'editor-contracts/bus';
import { describe, expect, it } from 'vitest';
import { startEngine } from './start.ts';

describe('startEngine', () => {
  it('publishes its first progress with no key, as the topic keeps its last record only', () => {
    const published: { topic: string; value: unknown; key: string | undefined }[] = [];
    const bus: EditorBus = {
      publish: (topic, value, opts) => {
        published.push({ topic: topic.name, value, key: opts?.key });
        return Promise.resolve();
      },
      watch: () => () => {},
    };
    startEngine(bus);
    expect(published).toEqual([
      {
        topic: parseProgress.name,
        value: { bytes: 0, lines: 0, ms: 0, reparsedBytes: 0 },
        key: undefined,
      },
    ]);
  });
});
