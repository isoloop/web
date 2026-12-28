// What the metrics strip says (decisions 97 and 99), for review in one place.
// Whole numbers for fps and ms; one decimal for seconds and MiB; whole KiB,
// rounded up, under 1 MiB, as the file list shows sizes (src/OpenFiles.tsx).
// No Isoloop code: the native builds carry it too.
import type { StatsReader } from 'editor-contracts/values';

const MIB = 1024 * 1024;
const kib = (bytes: number): string => String(Math.ceil(bytes / 1024));
const mib = (bytes: number): string => (bytes / MIB).toFixed(1);

/** Shown until there's a figure. */
export const NONE = '—';

export const STRIP_TEXT = {
  label: 'Measurements',
  fps: { label: 'Frame rate', value: (n: number) => `${Math.round(n)} fps` },
  frameGap: {
    label: 'Longest frame gap',
    title: 'The longest gap between two frames in the last 10 s',
    value: (ms: number) => `${Math.round(ms)} ms`,
  },
  input: {
    label: 'Input latency',
    title: 'Median time from an input to the next frame, over the last 10 s',
    value: (ms: number | null) => (ms === null ? 'no input yet' : `${Math.round(ms)} ms`),
  },
  parseTime: {
    label: 'Parse time',
    title: 'From the file’s first progress record to its end, on the page’s clock',
    value: (ms: number | undefined) => (ms === undefined ? NONE : `${(ms / 1000).toFixed(1)} s`),
  },
  parsed: {
    label: 'Parsed',
    /** In the file size's unit: KiB under 1 MiB, MiB from there. */
    value: (bytes: number | undefined, size: number | undefined) =>
      bytes === undefined || size === undefined
        ? NONE
        : size < MIB
          ? `${kib(bytes)} of ${kib(size)} KiB`
          : `${mib(bytes)} of ${mib(size)} MiB`,
  },
  parsedAgain: {
    label: 'Parsed again',
    value: (bytes: number | undefined) =>
      !bytes ? NONE : bytes < MIB ? `${kib(bytes)} KiB` : `${mib(bytes)} MiB`,
  },
  read: (reader: StatsReader) => `Stats read with: ${reader === 'topic' ? 'useTopic' : 'useWatch'}`,
} as const;
