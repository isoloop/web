# The price tables on a watcher (M8 Watchers W1, task 11)

Markets' two price tables and its alert rules read through `useWatch` (B, `use-watch/`) instead of a subscription (A, `subscriptions/`). Everything else in the build is the same, with `@isoloop/*@0.2.0-next.1` on both sides.

> **Update, 2026-12-17:** these figures were measured before the burst-rule fix (isoloop/isoloop#719), which can change them. Without the fix, a burst could be held to about one view per commit interval. The fix was measured on its own on bench machine 1, 2026-12-16 to 2026-12-17 (UTC): two local builds of `0.3.0-next.1` (`6c985e0`), one with the fix, under `placement=one` and `teams` ([`../m8-w2/`](../m8-w2/README.md)). On Chromium and Firefox, the fix raises `view` and `commits` by about 65 to 90 a second each, and all messages by about 205 to 285 a second. On WebKit, `view` rises by about 1 to 4 a second and all messages stay within the spread. On Chromium, main-thread CPU rises by about 10 pp and renderer CPU by about 14 to 15 pp. That run didn't measure watchers against subscriptions; [isoloop/web#470](https://github.com/isoloop/web/pull/470) did, with the fix, on 2026-12-17: about the same under `own`, and fewer messages under `teams` on every engine and under `one` on Firefox. The drop in messages and the CPU lean below were measured before the fix.

## Findings

- **Fewer messages on every engine and placement measured.** With the price tables on a watcher, the page and its workers post 233 to 324 fewer messages a second, 8 to 12 % of the total. The bus carried the same load on both builds: about 460 records and 413 publishes a second.

  | Engine, placement | A, subscriptions | B, `useWatch` | B − A, median (lowest to highest round) |
  | --- | --- | --- | --- |
  | Chromium, own | 3,013 messages/s | 2,778 messages/s | −254/s, −8 % (−424 to −133) |
  | Chromium, one | 2,595 messages/s | 2,268 messages/s | −324/s, −12 % (−342 to −35) |
  | Firefox, own | 3,014 messages/s | 2,755 messages/s | −233/s, −8 % (−382 to −96) |
  | WebKit, own | 2,961 messages/s | 2,693 messages/s | −279/s, −9 % (−436 to −160) |
  | WebKit, one | 2,475 messages/s | 2,177 messages/s | −302/s, −12 % (−335 to −292) |

- **Where the drop comes from.** `deliver` falls by about 290 a second (about 1,475 to 1,185). `view` adds 10 to 64 a second. Under `own`, `commits` adds about 45 a second: those are the ports that only watch, sending `seen` on a `commits` of their own.
- **The saving is in messages, not in values skipped.** On `prices.v1`, the values sent to the two watches are 99 to 100 % of the records (for example 6,995 values for 7,031 records). Markets' 80 price keys mostly change between frames, so a view carries most records. What changes is that one `view` carries many values where a subscription sends a `deliver` per batch.
- **Chromium's renderer CPU leans lower.** The median gap is about −8 pp at both placements (−16 to +2 pp under `one`, −12 to +4 pp under `own`), and main-thread CPU is −6 pp under `one` and −2 pp under `own`. Both spreads reach just above zero, so five rounds can't rule out round-to-round variation.
- **No cost showed beyond the spread.** Typing, late frames, frame time, first data and recovery after a block stay within the spread between rounds on Chromium and Firefox. Under `own` on Chromium, all 16 widgets had data 163 ms sooner with the watcher (−171 to −37 ms).
- **Two gaps in the data.**
  - The message probe couldn't read one Firefox thread under `placement=one`, on both builds, so there are no Firefox `one` message counts. That's a bug in the probe, not in the app (see Setup).
  - This harness has no WebKit project, so the CPU, typing and frame figures are Chromium and Firefox only. The message counts cover WebKit.
- **The trades table's record loss under `placement=one` (isoloop/web#366) wasn't looked for here.** These runs don't check row counts.

## Setup

- **Machine:** bench machine 1 (x64 CPU, 4 cores capped at 2.0 GHz), bench mode on, the container pinned to `--cpuset-cpus=2,4,6,8`, image `plant-compare` (Playwright 1.65.1), 2026-11-30.
- **A, subscriptions:** `5d1f16c`, web `main` before isoloop/web#345.
- **B, `useWatch`:** `2c046fc`, web `main` with #345. It differs from A only in #345's markets files.
- **Figures:** `compare:pairs --extra isoloop:own --extra isoloop:one --sizes normal --rounds 1 --hold 0 --engines chromium,firefox`, once per build per round, A and B alternating, 5 rounds. Raw results are in `*/pairs/`.
- **Messages:** a test-side probe (`probe.spec.ts.txt`, with `probe.config.ts.txt`) serves every JavaScript file the page and its workers load with a short prelude that counts `postMessage` calls on `MessagePort`, `Worker` and the worker global, by bus message type. It reads the bus rows from `kernel.inspect()` and counts over a 10 s window, 6 s after all widgets have data. No app code changes. It ran on Chromium, Firefox and WebKit at `own` and `one`, A and B alternating, 5 rounds. Raw results are in `*/messages/`.
- **The Firefox `one` gap:** reading the counter on one of that page's threads returns `undefined` in Firefox, which the probe's sum doesn't handle (`TypeError: Cannot read properties of undefined (reading 'total')`), on both builds.

## The A/B tables

Median gap B − A over the 5 rounds, with the lowest and highest round in brackets. Firefox reports no CPU or memory figures (Chromium on Linux only).

**`isoloop:own`**

| Figure | Chromium | Firefox |
| --- | --- | --- |
| Main-thread CPU | −2.4 pp (−9.2 to +0.7) | – |
| Renderer CPU, all threads | −7.9 pp (−12 to +3.5) | – |
| Memory, first reading | +6 MB (−3 to +10) | – |
| Typing (median of 5) | +3 ms (−5 to +22) | −8 ms (−25 to +7) |
| Late frames | 0 (0 to 0) | 0 (−4 to +4) |
| Frame time, 95th percentile | 0 ms (0 to 0) | 0 ms (0 to 0) |
| All 16 widgets with data | −163 ms (−171 to −37) | −52 ms (−377 to +119) |
| Recovery after a block | +4 ms (+4 to +29) | −2 ms (−102 to +25) |

**`isoloop:one`**

| Figure | Chromium | Firefox |
| --- | --- | --- |
| Main-thread CPU | −6.2 pp (−10 to +1.4) | – |
| Renderer CPU, all threads | −7.9 pp (−16 to +2.4) | – |
| Memory, first reading | −1 MB (−16 to +7) | – |
| Typing (median of 5) | +4 ms (−23 to +22) | −5 ms (−11 to +2) |
| Late frames | 0 (0 to 0) | 0 (0 to +1) |
| Frame time, 95th percentile | 0 ms (0 to 0) | 0 ms (0 to 0) |
| All 16 widgets with data | −20 ms (−23 to +91) | +37 ms (−17 to +59) |
| Recovery after a block | −20 ms (−24 to +43) | +19 ms (−697 to +28) |

<details>
<summary>Raw results</summary>

- `subscriptions/` (A) and `use-watch/` (B), each with:
  - `pairs/r1/` to `pairs/r5/`: one folder per round, per engine, as `run.ts` writes them.
  - `messages/r1/` to `messages/r5/`: one file per engine and placement, with the messages a second by type and the bus rows at the start and end of the window.
- `probe.spec.ts.txt` and `probe.config.ts.txt`: the message probe, kept as text so it isn't part of the app's build or tests.

</details>
