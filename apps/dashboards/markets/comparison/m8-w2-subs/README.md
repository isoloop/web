# The price tables on a watcher or on subscriptions, after W2 and the burst-rule fix (M8 Watchers W2, task 13b)

W1's comparison ([`../m8-watch/`](../m8-watch/README.md)) measured again on the library as it is now. Markets' two price tables and its alert rules read through `useWatch` (W) or through subscriptions (S), with everything else the same. Both builds are web `main` (`114a7bc`) with `@isoloop/*` packed from isoloop/isoloop `main` (`6d82659`), which has the burst-rule fix (isoloop/isoloop#719) and W2's runtime hub (isoloop/isoloop#629).

- **W, watchers:** markets as on `main`.
- **S, subscriptions:** the same, with #345's change to `src/env/isoloop.ts` taken back, so `useKeyed` folds the records of a `bus.subscribe` again through the app's own hooks, as before #345, which is W1's build A ([`../m8-watch/`](../m8-watch/README.md)). That's the only change: [`s-subscriptions.diff.txt`](s-subscriptions.diff.txt). The `/mixed/` build uses the same file, so it covers all three placements.

In the same session, task 13's builds A and C ran 30 more rounds of Firefox's recovery after a block under `placement=one`.

## Findings

- **Under `own`, the totals are about the same with a watcher or with subscriptions.** The page and its workers post about 1,900 to 2,000 messages a second either way, on all three engines: W − S is −5/s (−11 to +13) on Chromium, +9/s (−15 to +28) on Firefox and −11/s (−18 to +6) on WebKit. W1 measured 233 to 279 fewer a second under `own`, before the fix. W1 ran on `0.2.0-next.1`, where the two builds posted about 2,700 to 3,000 messages a second under `own`, against about 1,970 for S here. Since then, M10 Bus pacing has changed how the bus delivers records and sends publishes (isoloop/isoloop#588, isoloop/isoloop#589), so the two runs differ by more than the fix.
- **Under `one` and `teams`, fewer messages with a watcher.** On Firefox under `one`, and on all three engines under `teams`, the gap stays below zero in every round. On Chromium and WebKit under `one`, it crosses zero.

  | Engine, placement | W, watchers | S, subscriptions | W − S, median (lowest to highest round) |
  | --- | --- | --- | --- |
  | Chromium, own | 1,968 messages/s | 1,974 messages/s | −5/s (−11 to +13) |
  | Chromium, one | 1,239 messages/s | 1,260 messages/s | −22/s (−71 to +15) |
  | Chromium, teams | 1,553 messages/s | 1,615 messages/s | −62/s, −3.8 % (−67 to −51) |
  | Firefox, own | 1,988 messages/s | 1,984 messages/s | +9/s (−15 to +28) |
  | Firefox, one | 1,125 messages/s | 1,158 messages/s | −33/s, −2.9 % (−47 to −26) |
  | Firefox, teams | 1,561 messages/s | 1,689 messages/s | −144/s, −8.5 % (−150 to −108) |
  | WebKit, own | 1,910 messages/s | 1,916 messages/s | −11/s (−18 to +6) |
  | WebKit, one | 538 messages/s | 563 messages/s | −40/s (−93 to +24) |
  | WebKit, teams | 1,315 messages/s | 1,527 messages/s | −210/s, −13.7 % (−233 to −201), with a watch that gets about 6 views a second (see below) |

- **Where the messages go.** With a watcher, `deliver` falls by about 200 a second (medians −195 to −218; per round −180 to −225) under `own` and `teams` on every engine, and by 167 on Chromium and 125 on Firefox under `one`. In its place come `view` and `commits`:
  - Under `own`, each of the two tables has its own watch. Together they get about 105 views a second, and `commits` adds about 88 a second. That's about as many messages as `deliver` loses.
  - Under `one` and `teams`, the two tables share one watch per worker. On Chromium and Firefox, they get 41 to 53 views a second, and `commits` adds 28 to 39 a second.

  The bus carried the same load on both builds, about 460 records a second.
- **WebKit's pooled watch gets about 6 views a second.** That's under `one` and `teams`, against about 104 under `own`. The page applies half as many DOM changes (`patch`) as with subscriptions, 27 against 54 a second under `one` and 26 against 50 under `teams`. Under `one`, that's most of WebKit's drop (−25 of −40 a second); under `teams`, most of it is `deliver`. Task 13 measured the same 6 views a second on WebKit after W2 ([`../m8-w2/`](../m8-w2/README.md)). These runs don't explain why; isoloop/isoloop#733 follows it up.
- **One CPU cost showed, on Chromium under `one`; the other CPU, memory, typing and frame figures stayed within the spread.** Under `one`, Chromium's main-thread CPU is 0.4 pp higher with the watcher, and higher in every round (+0.3 to +1.0). Renderer CPU is +3.0 pp (−1.6 to +5.3). Two other figures lean one way on Chromium:
  - under `one`, first data comes 33 ms later (0 to +99);
  - under `teams`, all 16 widgets have data 20 ms sooner (−109 to −7).

  > **Correction, 2026-12-25:** a recount of the raw results found three more gaps that stay on one side of zero in all five rounds, so "the other CPU, memory, typing and frame figures stayed within the spread" leaves them out. Under `own`, Firefox has one late frame fewer with the watcher (−1, −3 to −1) and Chromium recovers from a block 5 ms sooner (−5 ms, −13 to −1). Under `teams`, the build with the watcher loads 1 KB more JavaScript, gzipped, on Chromium and Firefox (244 against 243 KB). All three are in the tables below.
  >
  > The recount also found that the totals include messages with no bus message type. In a pool these rise with the watcher, by about 52 a second on Chromium and 14 on Firefox. Without them, Chromium under `one` posts 6.1 % fewer messages with the watcher (−73/s, −122 to −38). These runs don't show what posts them.

  W1 measured Chromium's renderer CPU about 8 pp lower with the watcher, before the fix. With the fix, the tables redraw about once per frame of their worker (task 13).
- **Firefox's recovery under `one` has two groups, about 3,100 ms and about 3,850 ms, in every build measured.** In 30 rounds each, task 13's A was slow in 12 and C in 15. That's within what chance gives for the same rate (Fisher's exact test, two-sided, p = 0.60), so 30 rounds don't separate the builds. In the W/S rounds, W was slow in 3 of 5 and S in 5 of 5.

## Setup

- **Machine:** bench machine 1 (an x64 laptop CPU, 4 cores used, one thread each, fixed at 2.0 GHz; see [`apps/bench/machines.md`](../../../../bench/machines.md)). Bench mode was on and the container pinned to `--cpuset-cpus=2,4,6,8`. The image was `plant-bench` (Playwright 1.65.0, Node 26.13.0). The run went from 2026-12-17 01:12 to 03:04 UTC, after a smoke round with bench mode off whose figures aren't used.
- **Builds:** each build installs its packages from tarballs packed from that isoloop/isoloop commit, through `overrides` in `pnpm-workspace.yaml`. Nothing was published, and the apps' pins don't change.
  - W's and S's packages differ from task 13's C (`6850c30`) only in the TSDoc of the watch APIs, plus one import of `@isoloop/protocol/watches` at the top of `@isoloop/runtime`'s bundle. W's totals under `one` and `teams` land within 3 % of C's on Chromium and Firefox, and within 5 % on WebKit.
  - A and C were rebuilt from task 13's commits: A is `6c985e0` with [`burst-fix-on-6c985e0.diff.txt`](burst-fix-on-6c985e0.diff.txt), and C is `6850c30`. Their packed files match task 13's file for file.
- **W and S, 5 rounds:** each round runs both builds, and the order alternates W, S and S, W.
  - **Figures:** `compare:pairs --extra isoloop:own --extra isoloop:one --extra mixed:teams --sizes normal --rounds 1 --hold 0 --engines chromium,firefox`. Raw results are in `*/pairs/`.
  - **Messages:** task 13's message probe ([`../m8-w2/`](../m8-w2/README.md); [`probe.spec.ts.txt`](probe.spec.ts.txt), with [`probe.config.ts.txt`](probe.config.ts.txt)), with `W2_CONFIGS=isoloop:own,isoloop:one,mixed:teams`, on Chromium, Firefox and WebKit. It counts every `postMessage` on the page and its workers, by bus message type, over a 10 s window that starts 6 s after all 16 widgets have data. It also reads the bus rows from `kernel.inspect()`. No thread was left unread. Raw results are in `*/msgs/`.
- **Recovery recheck, 30 rounds:** each round runs A and C, and the order alternates A, C and C, A. The command was `compare:pairs --extra isoloop:one --sizes normal --rounds 1 --hold 0 --engines firefox`. The groups were set before the run: 2,900 to 3,300 ms, and 3,700 to 4,100 ms. Every round fell in one of them. Raw results are in `recheck/`.
- **The run:** [`run.sh.txt`](run.sh.txt).

## The W/S tables

Medians over the 5 rounds. A difference is the median of the per-round differences, with the lowest and highest round in brackets. Firefox reports no CPU or memory figures (they come from Chromium on Linux only).

### Messages a second, by type

`deliver` carries subscription records, `view` a watch's values, and `commits` the reader's commits, with the `seen` that settles a view. `patch` is the DOM changes a visual isolate sends the page.

| Placement | Engine | Type | W | S | W − S |
| --- | --- | --- | --- | --- | --- |
| own | Chromium | `deliver` | 771 | 984 | −203 (−223 to −194) |
| own | Chromium | `view` | 107 | 0 | +107 (+106 to +108) |
| own | Chromium | `commits` | 193 | 104 | +89 (+88 to +91) |
| own | Chromium | `patch` | 105 | 100 | +5 (+3 to +6) |
| own | Firefox | `deliver` | 786 | 987 | −200 (−215 to −191) |
| own | Firefox | `view` | 105 | 0 | +105 (+105 to +106) |
| own | Firefox | `commits` | 193 | 105 | +87 (+86 to +93) |
| own | Firefox | `patch` | 103 | 100 | +3 (+1 to +5) |
| own | WebKit | `deliver` | 749 | 952 | −204 (−209 to −191) |
| own | WebKit | `view` | 104 | 0 | +104 (+103 to +105) |
| own | WebKit | `commits` | 190 | 99 | +89 (+87 to +93) |
| own | WebKit | `patch` | 100 | 99 | +2 (0 to +3) |
| one | Chromium | `deliver` | 592 | 760 | −167 (−206 to −142) |
| one | Chromium | `view` | 53 | 0 | +53 (+53 to +54) |
| one | Chromium | `commits` | 137 | 99 | +39 (+38 to +40) |
| one | Chromium | `patch` | 106 | 99 | +7 (+1 to +8) |
| one | Firefox | `deliver` | 535 | 665 | −125 (−137 to −119) |
| one | Firefox | `view` | 45 | 0 | +45 (+44 to +46) |
| one | Firefox | `commits` | 125 | 95 | +29 (+29 to +33) |
| one | Firefox | `patch` | 91 | 89 | +1 (+1 to +2) |
| one | WebKit | `deliver` | 257 | 280 | −23 (−54 to +20) |
| one | WebKit | `view` | 6 | 0 | +6 (+4 to +9) |
| one | WebKit | `commits` | 72 | 70 | 0 (−5 to +4) |
| one | WebKit | `patch` | 27 | 54 | −25 (−30 to −22) |
| teams | Chromium | `deliver` | 769 | 974 | −205 (−209 to −197) |
| teams | Chromium | `view` | 53 | 0 | +53 (+52 to +53) |
| teams | Chromium | `commits` | 138 | 100 | +38 (+37 to +40) |
| teams | Chromium | `patch` | 102 | 100 | +2 (+1 to +4) |
| teams | Firefox | `deliver` | 799 | 1,017 | −218 (−225 to −191) |
| teams | Firefox | `view` | 41 | 0 | +41 (+40 to +42) |
| teams | Firefox | `commits` | 127 | 99 | +28 (+25 to +29) |
| teams | Firefox | `patch` | 84 | 92 | −9 (−9 to −6) |
| teams | WebKit | `deliver` | 763 | 961 | −195 (−220 to −180) |
| teams | WebKit | `view` | 6 | 0 | +6 (+5 to +7) |
| teams | WebKit | `commits` | 82 | 84 | −2 (−4 to 0) |
| teams | WebKit | `patch` | 26 | 50 | −25 (−26 to −20) |

**Values sent to watches on `prices.v1`, a second** (each record's value counted once per watch: two watches under `own`, one per worker under `one` and `teams`; none in S)

| Placement | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| own | 318 | 318 | 318 |
| one | 160 | 159 | 159 |
| teams | 160 | 173 | 159 |

### Figures from `compare:pairs`, W − S

**`isoloop:own`**

| Figure | Chromium | Firefox |
| --- | --- | --- |
| Main-thread CPU | +0.2 pp (−0.4 to +2.8) | – |
| Renderer CPU, all threads | −0.9 pp (−5.1 to +2.7) | – |
| Memory, first reading | −1 MB (−8 to +4) | – |
| Typing (median of 5) | +17 ms (−25 to +24) | 0 ms (−5 to +16) |
| Late frames | 0 (0 to 0) | −1 (−3 to −1) |
| Frame time, 95th percentile | 0 ms (0 to +0.1) | 0 ms (0 to 0) |
| First data | −15 ms (−345 to +74) | +31 ms (−43 to +176) |
| All 16 widgets with data | +20 ms (−3,630 to +130) | −19 ms (−428 to +484) |
| Recovery after a block | −5 ms (−13 to −1) | +5 ms (−109 to +33) |
| JS loaded, gzipped | 0 KB | 0 KB |

In W's first round on Chromium, `own` read all 16 widgets with data at 820 ms, against 4,412 to 4,565 ms in the other rounds; hence the −3,630.

**`isoloop:one`**

| Figure | Chromium | Firefox |
| --- | --- | --- |
| Main-thread CPU | +0.4 pp (+0.3 to +1.0) | – |
| Renderer CPU, all threads | +3.0 pp (−1.6 to +5.3) | – |
| Memory, first reading | −1 MB (−5 to 0) | – |
| Typing (median of 5) | +1 ms (−21 to +23) | +6 ms (−7 to +33) |
| Late frames | 0 (0 to 0) | 0 (−3 to 0) |
| Frame time, 95th percentile | 0 ms (−0.1 to +0.1) | 0 ms (0 to 0) |
| First data | +33 ms (0 to +99) | +17 ms (−117 to +109) |
| All 16 widgets with data | +10 ms (−91 to +12) | +38 ms (−35 to +65) |
| Recovery after a block | −3 ms (−24 to +22) | −75 ms (−974 to +57) |
| JS loaded, gzipped | 0 KB | 0 KB |

**`mixed:teams`**

| Figure | Chromium | Firefox |
| --- | --- | --- |
| Main-thread CPU | 0 pp (−1.0 to +0.4) | – |
| Renderer CPU, all threads | 0 pp (−3.2 to +0.7) | – |
| Memory, first reading | −2 MB (−4 to +4) | – |
| Typing (median of 5) | +2 ms (−21 to +21) | +4 ms (−4 to +11) |
| Late frames | 0 (0 to 0) | 0 (−1 to 0) |
| Frame time, 95th percentile | 0 ms (−0.1 to +0.1) | 0 ms (0 to 0) |
| First data | −24 ms (−90 to +23) | +3 ms (−68 to +54) |
| All 16 widgets with data | −20 ms (−109 to −7) | +23 ms (−119 to +57) |
| Recovery after a block | −13 ms (−23 to +5) | +1 ms (−15 to +19) |
| JS loaded, gzipped | +1 KB | +1 KB |

## The recovery recheck

Firefox, `placement=one`, recovery after a 3 s block of the price chart, 30 rounds per build.

| Build | Rounds near 3,100 ms | Their range | Rounds near 3,850 ms | Their range | Median of all 30 |
| --- | --- | --- | --- | --- | --- |
| A, before W2, with the fix | 18 | 3,069 to 3,107 ms | 12 | 3,794 to 3,966 ms | 3,101 ms |
| C, after W2 | 15 | 3,074 to 3,129 ms | 15 | 3,732 to 4,093 ms | 3,431 ms |

The slow rounds were 3, 8, 9, 13 to 17, 19, 22, 25 and 26 for A, and 3, 5, 7 to 9, 11, 12, 15, 17, 22 to 24, 26, 27 and 29 for C. With two groups this far apart, the median of all 30 depends on which group holds the 15th and 16th rounds, so the counts are the figure to read.

<details>
<summary>Raw results</summary>

- `w-watchers/` (W) and `s-subscriptions/` (S), each with:
  - `pairs/r1/` to `pairs/r5/`: one folder per round, per engine, as `run.ts` writes them.
  - `msgs/r1/` to `msgs/r5/`: one file per engine and configuration, with the messages a second by type and the bus rows at the start and end of the window.
- `recheck/a-before-w2-with-fix/` and `recheck/c-after-w2/`: `r1/` to `r30/`, one `compare:pairs` folder per round.
- `s-subscriptions.diff.txt`: S's change to the app.
- `burst-fix-on-6c985e0.diff.txt`: the fix as applied to build A.
- `probe.spec.ts.txt` and `probe.config.ts.txt`: the message probe, kept as text so it isn't part of the app's build or tests.
- `run.sh.txt`: the script that ran both parts on bench machine 1.

</details>
