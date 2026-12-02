**0.2.0-next.1 against 0.1.0.** 417 runs over 3 rounds, every copy reported, run straight through with no stop. Same machine (bench machine 1, 4 cores at 2.0 GHz), same `base` profile, same `calibration.json`, Chromium. js-bench at `8f361fe`: the 0.1.0 code with `@isoloop/*` set to 0.2.0-next.1 and `isoloop migrate 0.2` applied (`publish(topic, value, { key })`); `run.json` didn't record the commit. All figures are operations per second, the median of 3 rounds. The full comparison is in [`compare-0.1.0.md`](compare-0.1.0.md).

1. **Isoloop's throughput held.** 70 of 71 Isoloop figures are within the noise of 0.1.0 (3 %, or the spread between rounds when that's larger). The native figures held too (68 compared), so the machine and the browser behaved the same on both runs.
   - Sorting 10k numbers, 4 copies, a worker each: 910 then 912.
   - Small filter/map, 4 copies, a worker each: 2,553,358 then 2,539,164.

2. **One figure changed, and it's faster: the balancer sorting 10k numbers with 4 copies** went from 858 to 904 (+5 %), which is 99 % of plain Workers' 914, up from 94 %.

3. **`structuredClone` of a 5 MB object is still slower in Isoloop's worker,** by the same amount as in 0.1.0: one copy 6.3 against 7.2 on a plain Worker (88 %); four copies on the balancer 20.5 against 25.1. The cause is still unmeasured.

4. **Sharing a worker still changes two workloads,** as in 0.1.0: filter/map/reduce on 10k objects is faster when four copies share one worker (4,635 against the main thread's 2,805), and dedupe + group 10k is slower (1,028 against 1,232).

5. **The mixed scenario (2 heavy copies and 6 cheap ones):** a worker each 1,890,315, the balancer 1,618,405, one shared worker 333,948. The balancer's total is 7 % under 0.1.0's 1,734,621, inside its ±13 % spread between rounds, so it doesn't count as a change.
