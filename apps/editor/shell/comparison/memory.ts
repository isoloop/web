// Peak memory of the page's renderer during a parse, read from outside it
// (Chromium on Linux). Two readings, since neither is enough alone:
//
// - the highest summed PSS of a few samples a second, which shares out pages
//   mapped by several processes, but can miss a peak between two samples;
// - the kernel's own peak of the resident set (`VmHWM`), which misses nothing
//   but counts shared pages in full, and covers the process's whole life: each
//   page here has a browser of its own.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { pssMb } from 'compare/probes';

export interface Peak {
  /** PSS when the sampler started, MB. */
  startMb: number | null;
  peakMb: number | null;
  /** The kernel's peak resident set, summed over the processes, MB. */
  hwmMb: number | null;
  samples: number;
  /** The mean time one sample took, ms: what the sampler itself costs. */
  sampleMs: number;
}

/** `VmHWM` from a `/proc/<pid>/status`, in kB, or null without one. */
export function hwmKb(status: string): number | null {
  const m = /^VmHWM:\s+(\d+) kB/m.exec(status);
  return m?.[1] === undefined ? null : Number(m[1]);
}

function hwmMb(pids: readonly number[]): number | null {
  let kb = 0;
  for (const pid of pids) {
    try {
      const own = hwmKb(readFileSync(`/proc/${pid}/status`, 'utf8'));
      if (own === null) return null;
      kb += own;
    } catch {
      return null;
    }
  }
  return Math.round(kb / 1024);
}

/** Samples the processes' memory every `everyMs` until the returned function is called. */
export function sampleMemory(pids: readonly number[], everyMs: number): () => Peak {
  let samples = 0;
  let spent = 0;
  const read = (): number | null => {
    const from = performance.now();
    let mb: number | null = null;
    try {
      mb = pssMb([...pids]);
    } catch {
      // The process went between two reads.
    }
    spent += performance.now() - from;
    samples += 1;
    return mb;
  };
  const startMb = read();
  let peakMb = startMb;
  const higher = (mb: number | null): void => {
    if (mb !== null) peakMb = Math.max(peakMb ?? 0, mb);
  };
  const timer = setInterval(() => higher(read()), everyMs);
  return () => {
    clearInterval(timer);
    higher(read());
    return { startMb, peakMb, hwmMb: hwmMb(pids), samples, sampleMs: spent / samples };
  };
}
