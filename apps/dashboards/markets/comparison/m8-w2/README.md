# Pool members on one watch per worker, and the burst-rule fix (M8 Watchers W2, task 13)

Markets under `placement=one` (every isolate in one pool) and `placement=teams` (on `/mixed`, a pool per team), with three builds that differ only in the `@isoloop/*` packages. Each column is a local build of isoloop/isoloop, packed into the same web `main` (`114a7bc`):

- **A, before W2, with the fix:** isoloop `6c985e0`, which is W2 task 7 (isoloop/isoloop#619, deep-freezing watched values in dev) and the parent of isoloop/isoloop#620, where the rest of W2 starts. The burst-rule fix (isoloop/isoloop#719) is applied by hand. The diff is in [`burst-fix-on-6c985e0.diff.txt`](burst-fix-on-6c985e0.diff.txt).
- **B, before W2, without the fix:** isoloop `6c985e0` as it is.
- **C, after W2:** isoloop `6850c30`, `main` with the fix and W2's runtime hub (isoloop/isoloop#629).

C − A is W2's effect, and A − B is the fix's own. The W1 figures in [`../m8-watch/`](../m8-watch/README.md) were measured before the fix, on `0.2.0-next.1`.

## Findings

- **After W2, half the values cross to the watchers.** Markets' two price tables watch `prices.v1` from the same pool worker. Before W2, each table had its own watch, and the bus sent each record's value twice. After W2, the worker holds one watch for both. The values sent on `prices.v1` fall from about 320 a second to about 160 a second (348 to 174 on Firefox), at both placements and on all three engines. The records on the bus stayed the same, about 460 a second.
- **After W2, fewer messages on Chromium and Firefox.** The page and its workers post 65 to 110 fewer messages a second (5 to 7 % of the total). `view` falls by about half, from about 105 to 54 a second on Chromium, and `commits` falls by about 50 a second. On WebKit the change stays within the spread between rounds.

  | Engine, placement | A, before W2 | C, after W2 | C − A, median (lowest to highest round) |
  | --- | --- | --- | --- |
  | Chromium, one | 1,327 messages/s | 1,272 messages/s | −65/s, −4.9 % (−83 to −37) |
  | Chromium, teams | 1,659 messages/s | 1,550 messages/s | −110/s, −6.6 % (−115 to −101) |
  | Firefox, one | 1,206 messages/s | 1,135 messages/s | −85/s, −7.0 % (−89 to −61) |
  | Firefox, teams | 1,629 messages/s | 1,552 messages/s | −79/s, −4.8 % (−108 to −52) |
  | WebKit, one | 524 messages/s | 513 messages/s | −21/s (−46 to +21) |
  | WebKit, teams | 1,314 messages/s | 1,307 messages/s | −11/s (−31 to +12) |

- **W2 costs no CPU or memory beyond the spread.** Main-thread and renderer CPU, memory, typing, late frames and frame time stay within the spread on Chromium and Firefox. The page loads 5 KB more JavaScript, gzipped. Two figures lean one way:
  - under `teams` on Chromium, first data came 26 ms sooner (−86 to −13);
  - under `one` on Firefox, it came 113 ms later in the median round (−29 to +130).

  Under `placement=one` on Firefox, recovery after a block falls into two groups in every build, about 3,100 ms or about 3,800 to 4,000 ms: slow in 1 of 5 rounds for A, 2 for B and 3 for C. Five rounds can't separate the builds; a 30-round recheck of A and C is in [isoloop/web#470](https://github.com/isoloop/web/pull/470).
- **With the fix, bursts no longer get held.** Without the fix (B), the price tables' watches settled at about 15 views a second in most rounds, the held burst the fix removes. On Chromium and Firefox, in 1 or 2 of the 5 rounds per placement, B's bursts ran partly or fully free (36 to 106 views a second), which is why some A − B ranges come close to zero. With the fix (A), the watches get about 105 views a second on Chromium and 80 to 87 on Firefox.
- **The fix's extra renders cost CPU on Chromium.** The price tables now redraw about once per frame of their worker: the DOM changes the page applies go from about 32 to about 104 a second. That costs main-thread and renderer CPU:

  | Chromium, placement | Main-thread CPU, B → A | A − B | Renderer CPU, all threads, B → A | A − B |
  | --- | --- | --- | --- | --- |
  | one | 12.4 % → 22.2 % | +9.8 pp (+8.9 to +10.4) | 89.6 % → 102.9 % | +14.1 pp (+12.9 to +15.4) |
  | teams | 12.7 % → 21.9 % | +9.5 pp (+2.4 to +10.3) | 92.9 % → 106.4 % | +14.7 pp (+1.2 to +19.2) |

  Typing, late frames and frame time stay within the spread. After W2, main-thread CPU stays at A's level (22.1 % and 21.6 %). Fewer values cross, but the page still applies each table's renders.
- **WebKit barely moves with the fix.** Its watches got 9 to 14 views a second with or without the fix (6 after W2), and its total messages stay within the spread. These runs don't explain why; isoloop/isoloop#733 looks into it.

## Setup

- **Machine:** bench machine 1 (x64 laptop CPU, 4 cores used, one thread each, fixed at 2.0 GHz; see [`apps/bench/machines.md`](../../../../bench/machines.md)). Bench mode on, the container pinned to `--cpuset-cpus=2,4,6,8`, image `plant-bench` (Playwright 1.65.0, Node 26.13.0), 2026-12-16 23:02 to 2026-12-17 00:15 UTC.
- **Builds:** each column installs its packages from tarballs packed from that isoloop/isoloop commit, through `overrides` in `pnpm-workspace.yaml`. Nothing was published. The app code is the same in all three.
- **What differs between A and C:** 82 commits on isoloop/isoloop `main`. Besides W2 tasks 2 to 6 and 8 to 11 (task 2 moved the watch code without changing what it does; task 7 is already in A), they include bus and runtime fixes from the same weeks: replies across a bus restart, and `kernel.respond`. Markets uses neither. In C, a pool's worker freezes each value once when it applies a view. In A and B, task 7 freezes values only with the kernel's `dev`, which markets doesn't set, so A and B don't freeze.
- **Rounds:** 5 rounds. Each round runs every build once, and the order of the builds rotates from round to round. Each build runs both measurements:
  - **Figures:** `compare:pairs --extra isoloop:one --extra mixed:teams --sizes normal --rounds 1 --hold 0 --engines chromium,firefox`. Raw results are in `*/pairs/`.
  - **Messages:** the W1 message probe ([`probe.spec.ts.txt`](probe.spec.ts.txt), with [`probe.config.ts.txt`](probe.config.ts.txt)), on Chromium, Firefox and WebKit. It counts every `postMessage` on the page and its workers, by bus message type, over a 10 s window, 6 s after all 16 widgets have data. It also reads the bus rows from `kernel.inspect()`. It differs from W1's in two ways:
    - a configuration names its build;
    - a thread whose counter can't be read counts as unread instead of failing the sum. No thread was unread in these runs, Firefox `one` included.

    Raw results are in `*/msgs/`.
- **The run:** [`run.sh.txt`](run.sh.txt).

## The A/B tables

Medians over the 5 rounds. A difference is the median of the per-round differences, with the lowest and highest round in brackets. Firefox reports no CPU or memory figures (they come from Chromium on Linux only).

### Messages a second, by type

`deliver` carries subscription records, `view` a watch's values, and `commits` the reader's commits, with the `seen` that settles a view. `patch` is the DOM changes a visual isolate sends the page.

**`isoloop:one`**

| Engine | Type | A | B | C | C − A | A − B |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium | all | 1,327 | 1,092 | 1,272 | −65 (−83 to −37) | +262 (−44 to +297) |
| Chromium | `deliver` | 580 | 612 | 613 | +26 (+17 to +47) | −26 (−50 to +3) |
| Chromium | `view` | 105 | 15 | 54 | −51 (−53 to −51) | +90 (−1 to +91) |
| Chromium | `commits` | 188 | 98 | 138 | −49 (−50 to −49) | +89 (−3 to +92) |
| Chromium | `patch` | 104 | 32 | 105 | +1 (−3 to +2) | +72 (−2 to +73) |
| Firefox | all | 1,206 | 987 | 1,135 | −85 (−89 to −61) | +216 (+118 to +233) |
| Firefox | `deliver` | 535 | 535 | 544 | +7 (−6 to +19) | −1 (−8 to +3) |
| Firefox | `view` | 87 | 18 | 44 | −43 (−45 to −42) | +72 (+38 to +72) |
| Firefox | `commits` | 167 | 98 | 124 | −43 (−44 to −40) | +69 (+38 to +71) |
| Firefox | `patch` | 90 | 34 | 92 | +1 (−1 to +3) | +59 (+35 to +59) |
| WebKit | all | 524 | 527 | 513 | −21 (−46 to +21) | −3 (−24 to +26) |
| WebKit | `view` | 14 | 10 | 6 | −8 (−9 to −4) | +4 (0 to +6) |

**`mixed:teams`**

| Engine | Type | A | B | C | C − A | A − B |
| --- | --- | --- | --- | --- | --- | --- |
| Chromium | all | 1,659 | 1,374 | 1,550 | −110 (−115 to −101) | +285 (+127 to +302) |
| Chromium | `deliver` | 772 | 771 | 769 | −4 (−8 to +7) | 0 (−11 to +8) |
| Chromium | `view` | 106 | 16 | 52 | −54 (−55 to −53) | +89 (+50 to +91) |
| Chromium | `commits` | 190 | 99 | 137 | −52 (−53 to −50) | +89 (+50 to +91) |
| Chromium | `patch` | 102 | 32 | 102 | −2 (−4 to 0) | +69 (+40 to +70) |
| Firefox | all | 1,629 | 1,424 | 1,552 | −79 (−108 to −52) | +207 (+84 to +234) |
| Firefox | `deliver` | 803 | 797 | 801 | +9 (−22 to +12) | 0 (−13 to +13) |
| Firefox | `view` | 80 | 15 | 41 | −39 (−42 to −36) | +65 (+35 to +67) |
| Firefox | `commits` | 163 | 99 | 126 | −39 (−42 to −35) | +64 (+36 to +70) |
| Firefox | `patch` | 83 | 31 | 84 | +1 (−5 to +2) | +51 (+27 to +54) |
| WebKit | all | 1,314 | 1,318 | 1,307 | −11 (−31 to +12) | +3 (−23 to +6) |
| WebKit | `view` | 10 | 9 | 6 | −5 (−7 to −4) | +1 (−1 to +4) |

**Values sent to watchers on `prices.v1`, a second** (each record's value counted once per watch: two watches before W2, one after)

| Engine, placement | A | B | C | C − A |
| --- | --- | --- | --- | --- |
| Chromium, one | 319 | 320 | 159 | −160 (−160 to −159) |
| Chromium, teams | 319 | 320 | 159 | −159 (−160 to −159) |
| Firefox, one | 348 | 348 | 174 | −174 (−175 to −173) |
| Firefox, teams | 346 | 346 | 173 | −172 (−174 to −161) |
| WebKit, one | 319 | 318 | 159 | −158 (−165 to −157) |
| WebKit, teams | 314 | 317 | 159 | −157 (−158 to −154) |

### Figures from `compare:pairs`

**`isoloop:one`**

| Figure | Chromium, C − A | Chromium, A − B | Firefox, C − A | Firefox, A − B |
| --- | --- | --- | --- | --- |
| Main-thread CPU | +0.1 pp (−0.7 to +0.8) | +9.8 pp (+8.9 to +10.4) | – | – |
| Renderer CPU, all threads | +1.4 pp (−2.6 to +4.0) | +14.1 pp (+12.9 to +15.4) | – | – |
| Memory, first reading | +3 MB (−3 to +11) | +5 MB (+4 to +8) | – | – |
| Typing (median of 5) | −7 ms (−19 to +4) | +6 ms (−15 to +11) | −7 ms (−22 to +25) | +6 ms (−3 to +24) |
| Late frames | 0 (0 to 0) | 0 (0 to 0) | 0 (0 to 0) | 0 (0 to 0) |
| Frame time, 95th percentile | −0.1 ms (−0.1 to +0.1) | 0 ms (−0.1 to 0) | 0 ms (0 to 0) | 0 ms (0 to 0) |
| First data | +17 ms (−1 to +98) | +2 ms (−21 to +21) | +113 ms (−29 to +130) | −6 ms (−133 to +54) |
| All 16 widgets with data | −2 ms (−110 to +91) | +15 ms (−25 to +39) | −11 ms (−130 to +105) | +35 ms (−60 to +126) |
| Recovery after a block | +5 ms (0 to +19) | −9 ms (−17 to +46) | +25 ms (−4 to +894) | −18 ms (−905 to +949) |
| JS loaded, gzipped | +5 KB | +1 KB | +5 KB | +1 KB |

**`mixed:teams`**

| Figure | Chromium, C − A | Chromium, A − B | Firefox, C − A | Firefox, A − B |
| --- | --- | --- | --- | --- |
| Main-thread CPU | −0.5 pp (−0.7 to +0.2) | +9.5 pp (+2.4 to +10.3) | – | – |
| Renderer CPU, all threads | +0.5 pp (−3.2 to +0.8) | +14.7 pp (+1.2 to +19.2) | – | – |
| Memory, first reading | −3 MB (−4 to +2) | +3 MB (+2 to +7) | – | – |
| Typing (median of 5) | +3 ms (−4 to +13) | +2 ms (−20 to +4) | −3 ms (−9 to +8) | +1 ms (−12 to +14) |
| Late frames | 0 (0 to 0) | 0 (0 to 0) | 0 (0 to +1) | 0 (0 to 0) |
| Frame time, 95th percentile | 0 ms (−0.1 to +0.1) | 0 ms (−0.1 to +0.1) | 0 ms (0 to 0) | 0 ms (0 to 0) |
| First data | −26 ms (−86 to −13) | −16 ms (−51 to +48) | −27 ms (−99 to +136) | +17 ms (−35 to +45) |
| All 16 widgets with data | −6 ms (−103 to +74) | 0 ms (−91 to +126) | −27 ms (−118 to +20) | +60 ms (−37 to +101) |
| Recovery after a block | −4 ms (−26 to +8) | +9 ms (−6 to +43) | 0 ms (−11 to +7) | −5 ms (−11 to +29) |
| JS loaded, gzipped | +5 KB | 0 KB | +5 KB | 0 KB |

<details>
<summary>Raw results</summary>

- `a-before-with-fix/`, `b-before/` and `c-after/`, each with:
  - `pairs/r1/` to `pairs/r5/`: one folder per round, per engine, as `run.ts` writes them.
  - `msgs/r1/` to `msgs/r5/`: one file per engine and configuration, with the messages a second by type and the bus rows at the start and end of the window.
- `probe.spec.ts.txt` and `probe.config.ts.txt`: the message probe, kept as text so it isn't part of the app's build or tests.
- `run.sh.txt`: the script that ran the rounds on bench machine 1.
- `burst-fix-on-6c985e0.diff.txt`: the fix as applied to build A.

</details>
