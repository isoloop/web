# plant-bench on Isoloop 0.2.0-next.1

- **Isoloop:** `@isoloop/*@0.2.0-next.1`, React 19.3.1, Playwright 1.65.0.
- **Machine:** An x64 CPU, CPUs 2,4,6,8 at 2.0 GHz, 31 GB; Ubuntu 24.04.5 LTS; in `mcr.microsoft.com/playwright:v1.65.0-noble, Node 26.13.0, pnpm 12.16.1`; Node 26.13.0.
- **Browsers:** Chromium 158.0.8127.18, Firefox 159.0, WebKit 27.2.
- **Run:** started 2026-12-02T03:47:31.302Z, 5 interleaved rounds per configuration.
- **Adapted for this release:** `isoloop migrate 0.2` (from `isoloop@0.2.0-next.1`, run with `--write`) changed two files. In `src/isoloop/source.ts` it rewrote the bus call to the 0.2 shape, `bus.publish(handle(stream), value, key === undefined ? {} : { key })`. It left the file's own `BusLike` interface on the 0.1 shape, so `tsc` reports `source.ts(47,47): TS2554`; the build doesn't type-check and the call is right at runtime, so the run isn't affected. In `src/core/engines.ts` it added a "check this call by hand" comment above two `src.publish('alarms', …)` calls, which are the app's own `Source`, not the bus; comments only. Nothing was fixed by hand. Both gaps are isoloop/isoloop#551.
- **Firefox recovery:** Isoloop's recovery after the block is 0.5 to 0.9 s slower than on 0.1.0 (isoloop/isoloop#552). From isoloop 62713d1, the heartbeat kill leaves out the time the page's main thread ran late, and on Firefox it runs late during the block, so the kill comes 300 ms to 1.1 s later. Under `one` and `matched` most of that lateness comes from the runner's 50 ms poll; under `split` the page causes it without the poll. Recovery waits for T3's sensors, which get a record once a second, so a late restart that misses one record waits for the next: that's why rounds land near 3.6 s or 4.4 s.

## What we found

Chromium at 5 kHz, the heavier load. Medians over the rounds; each difference is the Isoloop side against its native build, round by round.

**Isoloop `one` against native:**

- Main-thread busy: 22% against 82%, 60 points lower (better), in all 5 rounds.
- CPU, all threads: 105% against 93%, 13 points higher (worse), in all 5 rounds.
- Typing, median of 5: 25 ms against 84 ms, 55 ms (65%) lower (better), in all 5 rounds.
- First data: 457 ms against 291 ms, 205 ms (70%) higher (worse), in all 5 rounds.
- All 72 widgets with data: 2.4 s against 1.3 s, 1.1 s (90%) higher (worse), in all 5 rounds.
- Recovery after a 3 s block: 3.5 s against 3.2 s, 267 ms (8%) higher (worse), in all 5 rounds.
- Memory after GC: 208 MB against 169 MB, 39 MB (23%) higher (worse), in all 5 rounds.

**Isoloop `matched` against native + workers:**

- Main-thread busy: 25% against 78%, 53 points lower (better), in all 5 rounds.
- CPU, all threads: 111% against 96%, 15 points higher (worse), in all 5 rounds.
- Typing, median of 5: 40 ms against 65 ms, 28 ms (43%) lower (better); the rounds ranged from −62 ms to +9 ms.
- First data: 677 ms against 317 ms, 361 ms (114%) higher (worse), in all 5 rounds.
- All 72 widgets with data: 1.5 s against 2.3 s, 741 ms (32%) lower (better); the rounds ranged from −806 ms to +307 ms.
- Recovery after a 3 s block: 2.9 s against 3.2 s, 310 ms (10%) lower (better), in all 5 rounds.
- Memory after GC: 273 MB against 227 MB, 49 MB (22%) higher (worse), in all 5 rounds.

## The figures

Lower is better. A is the native build, B the Isoloop placement; Δ is B − A within each round, its median over the rounds.

### Chromium, 1 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Main-thread busy | 66% | 23% | −43 points |
| CPU, all threads | 76% | 87% | +11 points |
| Typing, median of 5 | 34 ms | 21 ms | −13 ms (−38%) |
| First data | 278 ms | 503 ms | +268 ms (+96%) |
| All 72 widgets with data | 1.3 s | 2.4 s | +1.0 s (+79%) |
| Recovery after a 3 s block | 3.2 s | 3.4 s | +278 ms (+9%) |
| Memory after GC | 160 MB | 192 MB | +32 MB (+20%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Main-thread busy | 66% | 25% | −41 points |
| CPU, all threads | 80% | 92% | +11 points |
| Typing, median of 5 | 33 ms | 39 ms | +6 ms (+18%) |
| First data | 324 ms | 676 ms | +331 ms (+102%) |
| All 72 widgets with data | 1.6 s | 1.6 s | −26 ms (−2%) |
| Recovery after a 3 s block | 3.1 s | 2.8 s | −282 ms (−9%) |
| Memory after GC | 200 MB | 241 MB | +44 MB (+22%) |

### Chromium, 5 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Main-thread busy | 82% | 22% | −60 points |
| CPU, all threads | 93% | 105% | +13 points |
| Typing, median of 5 | 84 ms | 25 ms | −55 ms (−65%) |
| First data | 291 ms | 457 ms | +205 ms (+70%) |
| All 72 widgets with data | 1.3 s | 2.4 s | +1.1 s (+90%) |
| Recovery after a 3 s block | 3.2 s | 3.5 s | +267 ms (+8%) |
| Memory after GC | 169 MB | 208 MB | +39 MB (+23%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Main-thread busy | 78% | 25% | −53 points |
| CPU, all threads | 96% | 111% | +15 points |
| Typing, median of 5 | 65 ms | 40 ms | −28 ms (−43%) |
| First data | 317 ms | 677 ms | +361 ms (+114%) |
| All 72 widgets with data | 2.3 s | 1.5 s | −741 ms (−32%) |
| Recovery after a 3 s block | 3.2 s | 2.9 s | −310 ms (−10%) |
| Memory after GC | 227 MB | 273 MB | +49 MB (+22%) |

### Firefox, 1 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 116 ms | 80 ms | −25 ms (−22%) |
| First data | 347 ms | 747 ms | +411 ms (+118%) |
| All 72 widgets with data | 1.4 s | 2.6 s | +1.2 s (+82%) |
| Recovery after a 3 s block | 3.4 s | 4.2 s | +852 ms (+25%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 115 ms | 79 ms | −36 ms (−31%) |
| First data | 486 ms | 1.1 s | +577 ms (+119%) |
| All 72 widgets with data | 2.4 s | 2.0 s | −404 ms (−17%) |
| Recovery after a 3 s block | 3.3 s | 3.8 s | +409 ms (+12%) |

### Firefox, 5 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 123 ms | 103 ms | −18 ms (−15%) |
| First data | 305 ms | 866 ms | +538 ms (+176%) |
| All 72 widgets with data | 1.2 s | 2.6 s | +1.4 s (+115%) |
| Recovery after a 3 s block | 3.4 s | 4.2 s | +821 ms (+24%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 129 ms | 91 ms | −24 ms (−19%) |
| First data | 418 ms | 1.1 s | +603 ms (+144%) |
| All 72 widgets with data | 2.4 s | 1.9 s | −516 ms (−21%) |
| Recovery after a 3 s block | 3.4 s | 4.2 s | +831 ms (+25%) |

### WebKit, 1 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 21 ms | 134 ms | +113 ms (+538%) |
| First data | 359 ms | 698 ms | +326 ms (+91%) |
| All 72 widgets with data | 1.5 s | 2.7 s | +1.3 s (+90%) |
| Recovery after a 3 s block | 3.5 s | 4.0 s | +451 ms (+13%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 31 ms | 220 ms | +180 ms (+581%) |
| First data | 374 ms | 898 ms | +519 ms (+139%) |
| All 72 widgets with data | 2.3 s | 2.1 s | −115 ms (−5%) |
| Recovery after a 3 s block | 3.5 s | 3.5 s | +20 ms (+1%) |

### WebKit, 5 kHz

**native (A) and Isoloop `one` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 21 ms | 222 ms | +202 ms (+962%) |
| First data | 361 ms | 744 ms | +383 ms (+106%) |
| All 72 widgets with data | 1.3 s | 2.9 s | +1.5 s (+116%) |
| Recovery after a 3 s block | 3.5 s | 4.0 s | +495 ms (+14%) |

**native + workers (A) and Isoloop `matched` (B)**

| Figure | A | B | Δ (B − A) |
| --- | --- | --- | --- |
| Typing, median of 5 | 34 ms | 245 ms | +217 ms (+638%) |
| First data | 382 ms | 975 ms | +593 ms (+155%) |
| All 72 widgets with data | 2.3 s | 2.0 s | +589 ms (+26%) |
| Recovery after a 3 s block | 3.5 s | 3.9 s | +440 ms (+13%) |

## Details

<details>
<summary>Each Δ’s spread over the rounds</summary>

**Chromium, 1 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Main-thread busy | 5 | −44 points | −42 points |
| CPU, all threads | 5 | +8 points | +12 points |
| Typing, median of 5 | 5 | −33 ms | +12 ms |
| First data | 5 | +169 ms | +347 ms |
| All 72 widgets with data | 5 | +949 ms | +1.1 s |
| Recovery after a 3 s block | 5 | +240 ms | +395 ms |
| Memory after GC | 5 | +28 MB | +39 MB |

**Chromium, 1 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Main-thread busy | 5 | −49 points | −39 points |
| CPU, all threads | 5 | +5 points | +14 points |
| Typing, median of 5 | 5 | −9 ms | +12 ms |
| First data | 5 | +166 ms | +422 ms |
| All 72 widgets with data | 5 | −667 ms | +420 ms |
| Recovery after a 3 s block | 5 | −419 ms | −208 ms |
| Memory after GC | 5 | +41 MB | +47 MB |

**Chromium, 5 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Main-thread busy | 5 | −66 points | −58 points |
| CPU, all threads | 5 | +6 points | +14 points |
| Typing, median of 5 | 5 | −81 ms | −30 ms |
| First data | 5 | +140 ms | +245 ms |
| All 72 widgets with data | 5 | +1.1 s | +1.2 s |
| Recovery after a 3 s block | 5 | +198 ms | +389 ms |
| Memory after GC | 5 | +37 MB | +42 MB |

**Chromium, 5 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Main-thread busy | 5 | −61 points | −52 points |
| CPU, all threads | 5 | +11 points | +17 points |
| Typing, median of 5 | 5 | −62 ms | +9 ms |
| First data | 5 | +197 ms | +451 ms |
| All 72 widgets with data | 5 | −806 ms | +307 ms |
| Recovery after a 3 s block | 5 | −374 ms | −170 ms |
| Memory after GC | 5 | +40 MB | +55 MB |

**Firefox, 1 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | −45 ms | +6 ms |
| First data | 5 | +178 ms | +473 ms |
| All 72 widgets with data | 5 | +977 ms | +1.3 s |
| Recovery after a 3 s block | 5 | +713 ms | +911 ms |

**Firefox, 1 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | −46 ms | −8 ms |
| First data | 5 | +430 ms | +695 ms |
| All 72 widgets with data | 5 | −446 ms | +467 ms |
| Recovery after a 3 s block | 5 | +292 ms | +1.2 s |

**Firefox, 5 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | −57 ms | −14 ms |
| First data | 5 | +433 ms | +626 ms |
| All 72 widgets with data | 5 | +1.4 s | +1.5 s |
| Recovery after a 3 s block | 5 | +586 ms | +939 ms |

**Firefox, 5 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | −43 ms | −16 ms |
| First data | 5 | +490 ms | +736 ms |
| All 72 widgets with data | 5 | −580 ms | +510 ms |
| Recovery after a 3 s block | 5 | +372 ms | +1.2 s |

**WebKit, 1 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | +93 ms | +196 ms |
| First data | 5 | −159 ms | +379 ms |
| All 72 widgets with data | 5 | −209 ms | +1.4 s |
| Recovery after a 3 s block | 5 | +381 ms | +648 ms |

**WebKit, 1 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | +96 ms | +212 ms |
| First data | 5 | +288 ms | +632 ms |
| All 72 widgets with data | 5 | −448 ms | +629 ms |
| Recovery after a 3 s block | 5 | −108 ms | +521 ms |

**WebKit, 5 kHz: native (A) and Isoloop `one` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | +149 ms | +210 ms |
| First data | 5 | +279 ms | +425 ms |
| All 72 widgets with data | 5 | +1.4 s | +1.7 s |
| Recovery after a 3 s block | 5 | +393 ms | +567 ms |

**WebKit, 5 kHz: native + workers (A) and Isoloop `matched` (B)**

| Figure | Rounds | Lowest Δ | Highest Δ |
| --- | --- | --- | --- |
| Typing, median of 5 | 5 | +171 ms | +310 ms |
| First data | 5 | +461 ms | +610 ms |
| All 72 widgets with data | 5 | −490 ms | +727 ms |
| Recovery after a 3 s block | 5 | +291 ms | +680 ms |

</details>

<details>
<summary>Measured alongside, without a pair</summary>

| | Chromium, 1 kHz | Chromium, 5 kHz | Firefox, 1 kHz | Firefox, 5 kHz | WebKit, 1 kHz | WebKit, 5 kHz |
| --- | --- | --- | --- | --- | --- | --- |
| Isoloop `split`: Main-thread busy | 27% | 28% | – | – | – | – |
| Isoloop `split`: CPU, all threads | 108% | 130% | – | – | – | – |
| Isoloop `split`: Typing, median of 5 | 37 ms | 47 ms | 86 ms | 92 ms | 229 ms | 230 ms |
| Isoloop `split`: First data | 873 ms | 869 ms | 1.3 s | 1.3 s | 1.2 s | 1.3 s |
| Isoloop `split`: All 72 widgets with data | 1.8 s | 1.7 s | 2.5 s | 2.2 s | 2.9 s | 3.1 s |
| Isoloop `split`: Recovery after a 3 s block | 3.4 s | 3.4 s | 4.1 s | 4.4 s | 4.2 s | 4.2 s |
| Isoloop `split`: Memory after GC | 290 MB | 334 MB | – | – | – | – |

</details>

<details>
<summary>Stopped pages (0)</summary>

None.

</details>

<details>
<summary>Method, and how to run it again</summary>

Each configuration runs one page at a time, interleaved: round 1 runs every configuration once, then round 2, so drift on the machine falls on both sides of a pair. On each page: 6 s of warm-up, a 10 s window with no input (main-thread busy is CDP `TaskDuration`, all-thread CPU is the renderer’s, both as a share of one core), 5 keystrokes into a widget’s filter (typing), memory after a forced GC in the page and every worker (renderer PSS, Chromium on Linux), then a 3 s block of one machine’s gauges (recovery: until every affected widget shows data from after the click). Firefox and WebKit report the timings only. Raw results are the JSON files beside this one, one per page; `run.json` and `environment.json` hold the arguments, the machine and the versions.

```bash
pnpm --filter ./apps/bench/plant bench
```

</details>

