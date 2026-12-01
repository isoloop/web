# The health-score probe on a watcher (M8 Watchers W1, task 11)

Plant's health-score widgets read `plant.<m>.health` through `useWatch` (B) instead of a subscription (A). Everything else in the build is the same: `isoloop:matched`, `@isoloop/*@0.2.0-next.0` on both sides.

## Findings

- **Every health record reached its watcher.** Each of the 8 health topics gets 1 record a second. With the probe, the bus rows show 8 watches with 1 live key each, and on all three engines the records counted on the watches equal the values sent to them (224 to 232 of each, after about 29 s). Nothing stalled, and nothing was skipped: at 1 record a second there's no burst to fold.
- **One subscription per machine moved to a watch.** The health topics went from 24 subscriptions to 16 subscriptions and 8 watches. The fleet engine and the alarms widgets still subscribe. The bus as a whole carried the same load: about 250 records a second at 1 kHz and 385 at 5 kHz on both builds.
- **No cost showed beyond the spread.** On every figure and engine, the probe's gap to the baseline stays within the spread between rounds. The open risk in the plan, that a slow topic's views and `commits` might not line up and cost extra, didn't show at this load.
- **Firefox recovery at 5 kHz: no gap in 30 more rounds.** In the 5 rounds below, recovery after the 3 s block was slower with the probe in 4 (median +694 ms). A recheck of only that figure, 30 interleaved rounds per build on `0.2.0-next.1` (isoloop/web#377), found no gap: medians of 3797 ms without the probe and 3978 ms with it, and the probe slower in 15 of the 30 paired rounds. On both builds, recovery lands near 3.6 s or near 4.4 s, about half the time each (14 of 30 rounds near 4.4 s without the probe, 15 of 30 with it). In web#360's 5 rounds on `0.2.0-next.0`, the probe's build landed near 4.4 s in 4 rounds and the build without it in 1. See [Firefox recovery, rechecked](#firefox-recovery-rechecked).
- **Leaning one way, not explained.**
  - Chromium, 1 kHz: all 72 widgets had data sooner with the probe (median −743 ms), but that comes from 3 slow baseline rounds (about 2.5 s against 1.6 s), not from the probe's own rounds.
  - Chromium: memory at the first reading is about +5 MB at both rates. That matches a second store per health widget on the watch side.

  Five rounds aren't enough to tell these from noise.
- **Port messages weren't counted.** The bus metrics have no message counts. By the protocol, a watched health record costs one `view` where it cost one `deliver`, with `seen` riding on a `commits` the port sends anyway, so the message count should be the same. A measured count needs a probe in the worker ports, which this run doesn't have.
- **The timing tests that failed locally under load in task 10 pass here.** On both builds, `firefox-load` passed 3 of 3, including the input budget at 1 and 2 kHz, and `agent-cost` passed 12 of 12 over 3 rounds.

The markets half of task 11 (`useTopic` against `useWatch` on the price tables) comes in its own recording once markets moves to `useWatch` (isoloop/web#345).

## Setup

- **Machine:** bench machine 1 (x64 CPU, 4 cores capped at 2.0 GHz), bench mode on, the container pinned to `--cpuset-cpus=2,4,6,8`, image `mcr.microsoft.com/playwright:v1.65.0-noble`, 2026-11-29.
- **A, without the probe:** `61e749a`, the apps on `0.2.0-next.0` before isoloop/web#355.
- **B, with the probe:** `5947fbb` (web `main`, with #355). Its plant code is the same as `b0e0d5d`, and differs from A only in #355's six files.
- **Runs:** `compare:pairs --extra isoloop:matched --rates 1,5 --rounds 1 --hold 0 --engines chromium,firefox,webkit`, once per build per round, A and B alternating, 5 rounds.
- **Bus rows:** a probe outside the repo read `kernel.inspect()`'s bus metrics on each build, at 1 and 5 kHz, 6 s after all 72 widgets had data and again 20 s later. The second reading is in `bus/`.

## The A/B tables

**At 1 kHz.** Median gap B − A over the 5 rounds, with the lowest and highest round in brackets.

| Figure | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Main-thread CPU | −1 pp (−2 pp to +0 pp) | – | – |
| CPU, all threads | −0 pp (−10 pp to +8 pp) | – | – |
| Memory, first reading | +5 MB (−7 MB to +14 MB) | – | – |
| Typing (median of 5) | −19 ms (−24 ms to +1 ms) | +2 ms (−37 ms to +15 ms) | +20 ms (−4 ms to +115 ms) |
| Late frames | 0 (0 to 0) | 0 (−1 to 0) | +11 (−17 to +27) |
| All 72 widgets with data | −743 ms (−867 ms to +3 ms) | −76 ms (−598 ms to +697 ms) | +34 ms (−144 ms to +249 ms) |
| Recovery after a 3 s block | −23 ms (−115 ms to +77 ms) | −174 ms (−314 ms to +202 ms) | −177 ms (−350 ms to +411 ms) |

**At 5 kHz.** Median gap B − A over the 5 rounds, with the lowest and highest round in brackets.

| Figure | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Main-thread CPU | −1 pp (−2 pp to +1 pp) | – | – |
| CPU, all threads | +3 pp (−2 pp to +6 pp) | – | – |
| Memory, first reading | +5 MB (−1 MB to +6 MB) | – | – |
| Typing (median of 5) | +3 ms (−22 ms to +11 ms) | +16 ms (−9 ms to +40 ms) | −2 ms (−22 ms to +19 ms) |
| Late frames | 0 (0 to 0) | 0 (−1 to +1) | −2 (−13 to +15) |
| All 72 widgets with data | +2 ms (−15 ms to +17 ms) | +48 ms (−865 ms to +897 ms) | −162 ms (−522 ms to +871 ms) |
| Recovery after a 3 s block | −32 ms (−140 ms to +49 ms) | +694 ms (−339 ms to +822 ms) | +52 ms (−715 ms to +408 ms) |

Firefox's recovery gap at 5 kHz didn't hold up in the recheck below.

Firefox and WebKit report no CPU or memory figures (Chromium on Linux only).

## Firefox recovery, rechecked

Only Firefox, 5 kHz, `isoloop:matched`, recovery after the 3 s block, on bench machine 1 (same machine, image and pinning as above), 2026-12-01. Both builds use `@isoloop/*@0.2.0-next.1`, which adds `useWatch` frame pacing (isoloop#535).

- **A, without the probe:** web `cb46e00` with `HealthScore` back on `useLatest` (one line).
- **B, with the probe:** web `cb46e00`.
- **Runs:** `compare:pairs --extra isoloop:matched --rates 5 --rounds 1 --hold 0 --engines firefox`, once per build per round, 30 rounds, the order alternating A B, B A.

| | Without the probe (A) | With the probe (B) |
| --- | --- | --- |
| Median | 3797 ms | 3978 ms |
| Lowest to highest | 3400 to 4624 ms | 3466 to 4521 ms |
| Rounds near 3.6 s (under 4.1 s) | 16, median 3591 ms | 15, median 3671 ms |
| Rounds near 4.4 s (over 4.1 s) | 14, median 4436 ms | 15, median 4383 ms |

Per round, B − A has a median of −19 ms, and B was slower in 15 of 30 rounds. Shuffling the 60 runs between the two builds 20,000 times gives a median gap at least this large 80% of the time. The two builds don't differ here. Why recovery lands near one of two values on both builds isn't known.

<details>
<summary>Raw results</summary>

- `firefox-recheck/`: the recheck's 30 rounds per build, `without-probe/r1/` to `r30/` and `with-probe/r1/` to `r30/`.
- `without-probe/` and `with-probe/`: `r1/` to `r5/` (one folder per round, per engine and rate, as `run.ts` writes them), `bus/` (the bus rows), and `agent-cost/` (the timing re-check).

</details>
