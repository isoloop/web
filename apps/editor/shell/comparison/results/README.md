# The large-file editor's three builds, measured

The [large-file editor](../../README.md) opens a log file, parses it and lets you query and scroll it while the parse runs. The same editor and engine, loaded as two Module Federation remotes, run in three builds:

- **Native:** the editor and the engine on the main thread, with no Isoloop. The output still goes to storage through a small worker.
- **Native + worker:** the engine in a worker of the page's own, and the editor on the main thread, with no Isoloop.
- **Isoloop:** the editor and the engine each as an isolate, on a worker of its own, with the bus between them.

Measured on 2026-12-26 on [bench machine 1](../../../../bench/machines.md): an x64 laptop CPU, 4 cores at 2.0 GHz, headless Chromium 158 and Firefox 159, five rounds. The app is this repo at `3612937`, on `@isoloop/*` 0.3.0-next.5. The files are 1, 10, 60 and 200 MiB of generated NDJSON logs.

**How to read the figures.** Each is the median of five rounds. A difference is the Isoloop build's figure minus the other's in the same round: the median, with the lowest and highest round in brackets. So a difference isn't always the gap between the two medians beside it. **Painted** means that the browser was about to paint the frame that shows the change. It isn't the moment the pixels light up. The tables show painted times, and [the details](#when-the-page-had-the-change) have the time the page itself had the change. A difference under about 10% in one cell is too close to call by itself. Where the text below names a smaller one, it says whether it went the same way in all five rounds.

## Findings

1. **Both builds with the engine off the main thread leave the page free during a parse.** Parsing 200 MiB in Chromium keeps the main thread busy for 8.84 s in Native, 1.06 s in Native + worker and 0.80 s in Isoloop. A plain worker does most of that, without Isoloop.
2. **What the editor writes in answer to a key comes later in Isoloop.** The figure is the time from a key to the error line under the query box, which repeats the typed text and is drawn by the editor. During a 200 MiB parse in Chromium its median, painted, is 7.8 ms in Native, 9.1 ms in Native + worker and 28.3 ms in Isoloop. In Firefox it's 3.5, 3.3 and 11.5 ms. Isoloop's editor runs in a worker, so the key goes there and the line comes back. In the other two builds the editor is on the main thread, so this compares an editor in an isolate with one on the main thread. The page's next frame after a key, whatever is in it, comes after 7.8, 9.1 and 9.3 ms in Chromium. The typed character isn't drawn by the editor: the [query box](../../../editor/src/query/QueryBox.tsx) is a field the browser fills on the main thread in every build, and the editor only reads it. No figure here times the character.
3. **Page reads are slower in Isoloop.** In Chromium, a jump to a part of a 200 MiB file that the viewer hasn't read takes 30.9 ms in Native, 31.4 ms in Native + worker and 47.3 ms in Isoloop. In Firefox it's 43, 46 and 68 ms. A read ends at a frame, so these medians move in steps of a frame ([why](#page-reads-in-frames)).
4. **Isoloop parses large files sooner than Native, and later than Native + worker.** In Chromium at 200 MiB it's 15.6 s in Native, 13.7 s in Native + worker and 14.0 s in Isoloop. Against Native + worker, Isoloop was later in every round at every size: by 13% at 1 MiB (15 ms), 7% at 10 MiB and about 2% at 60 and 200 MiB. Against Native it was sooner by about 10% at 60 and 200 MiB, and too close to call at 1 and 10 MiB. In Firefox the differences are under 10%. Against Native, Isoloop was sooner in every round at 10, 60 and 200 MiB, by 2% to 7%. Against Native + worker it was later in every round at 200 MiB, by about 5% (1.7 s), and the rounds went both ways at the smaller sizes.
5. **Isoloop uses more CPU over all threads than Native + worker, at every size and in every round.** At 200 MiB in Chromium that's 14.41 s against 13.40 s, about 7% more, with 16.10 s in Native. On small files it uses more than Native too, by over 10%: 0.26 s against 0.22 s at 1 MiB, and 1.08 s against 0.97 s at 10 MiB.
6. **Isoloop starts with more memory.** Before a file is open in Chromium, the page holds 108 MB, against 95 MB in Native and 92 MB in Native + worker (PSS, the page's share of shared memory). Its peak on 200 MiB, by the kernel's count, is 334 MB, below Native's 382 MB and above Native + worker's 301 MB (RSS, with shared memory in full). The two counts can't be compared with each other.
7. **It loads more scripts:** 27 files and 360 KB gzipped, against 17 files and 269 KB in both native builds. The native builds' figure has the [topics' code](#scripts-and-the-topics-code-in-the-native-pages) in it, which they load but never publish or read a topic with, so a native app without it would be smaller still.
8. **The first output row comes later in Firefox.** It's painted 152 ms after a 200 MiB file is opened, against 122 ms in Native and 136 ms in Native + worker. In Chromium the three are too close to call.
9. **After a crash, Isoloop's engine is back later than the page's own worker:** 442 ms against 379 ms at 200 MiB in Chromium, and 478 ms against 426 ms in Firefox. At that size both then read about 100 MiB again, and Isoloop passes the point of the crash 111 ms later in Chromium, about 2%, and later in every round. In Firefox the rounds went both ways. In Native nothing restarts the engine.
10. **Native has late frames while you scroll in Chromium.** During a 200 MiB parse, 2.5% of its frames came over 25 ms after the one before, and none did in the other two builds. In Firefox late frames are too few to tell the builds apart.

## Against Native + worker

Native + worker is the closest thing to Isoloop without Isoloop, so this is the comparison that says what Isoloop itself costs. At 200 MiB:

| What Isoloop costs | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Key to the editor's error line painted, Chromium | 9.1 ms | 28.3 ms | +19.3 ms (+18.8 to +19.9) |
| Key to the editor's error line painted, Firefox | 3.3 ms | 11.5 ms | +8.2 ms (+7.2 to +8.9) |
| Page read painted, Chromium | 31.4 ms | 47.3 ms | +5.5 ms (+3.0 to +17.3) |
| Page read painted, Firefox | 46 ms | 68 ms | +22 ms (+21 to +35) |
| Parse, Chromium | 13,748 ms | 13,972 ms | +223 ms (+149 to +308) |
| Parse, Firefox | 32,548 ms | 34,609 ms | +1,666 ms (+845 to +2,275) |
| CPU, all the page's threads, Chromium | 13.40 s | 14.41 s | +1.00 s (+0.96 to +1.16) |
| Memory before the open (PSS), Chromium | 92 MB | 108 MB | +16 MB (+15 to +18) |
| Peak memory, the kernel's (RSS), Chromium | 301 MB | 334 MB | +32 MB (+31 to +36) |
| Crash to the new engine's first progress, Chromium | 379 ms | 442 ms | +64 ms (+61 to +65) |
| Crash to the new engine's first progress, Firefox | 426 ms | 478 ms | +52 ms (+19 to +56) |
| First output row painted, Firefox | 136 ms | 152 ms | +16 ms (+2 to +28) |
| Scripts loaded, gzipped | 269 KB | 360 KB | +91 KB |

| Where Isoloop measured lower | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Main thread busy during the parse, Chromium | 1.06 s | 0.80 s | −0.24 s (−0.29 to −0.21) |
| Longest time between frames while scrolling, Chromium | 24 ms | 20 ms | −3 ms (−4 to −2) |

**Beside the page reads in Chromium:** +5.5 ms isn't 47.3 − 31.4, because the differences are taken round by round. Native + worker's median was about 31 ms in four rounds and 45 ms in one, and Isoloop's was about 37 ms in two rounds and 48 ms in three ([why the medians move in steps](#page-reads-in-frames)). The parse and CPU differences are under 10%, but went the same way in all five rounds.

A plain worker frees the main thread too: 8.84 s busy in Native, 1.06 s in Native + worker, 0.80 s in Isoloop. Main-thread time and the longest gap between frames are the two figures in the main tables where Isoloop measured lower than Native + worker by more than 10%, and lower in every round. Both were lower at 60 and 200 MiB in Chromium. In Firefox the longest gap is too close to call, and main-thread time can't be read there. Two more went that way in Firefox. The page's next frame after a key came about 1 ms sooner ([typing](#typing-during-the-parse)); in Isoloop that frame has the editor's answer for only about one key in four, so it isn't in the table. In Chromium that frame came later in every round, by 0.3 ms at 200 MiB and 1.0 ms at 60 MiB. The second in Firefox is late frames at 200 MiB: fewer in every round, but that's 0 to 2 frames a round against 2 to 4, too few to call.

What Isoloop adds to this app beyond a worker isn't a speed figure:

- **A blocked editor doesn't block the page.** When the editor is kept busy for 3 s, the page stays free in the Isoloop build and stops with it in both native builds ([`block.load.spec.ts`](../../e2e/block.load.spec.ts)).
- **A crashed editor comes back by itself,** with the parse's latest values. In the native builds it takes a reload ([`crash.spec.ts`](../../e2e/crash.spec.ts), "the editor's crash").
- **The restart rule comes from the library, for both parts.** The app sets nothing: the editor and the engine get the kernel's default rule. Native + worker restarts its engine by the same rule, with code of its own ([`restarts.ts`](../../src/native/restarts.ts); [`crash.spec.ts`](../../e2e/crash.spec.ts), "the engine's crash" and "a fourth crash in a row stops the engine").
- **Where a part runs is a setting.** The same remotes run on the main thread or in an isolate, by a URL parameter ([`smoke.spec.ts`](../../e2e/smoke.spec.ts)).
- **Each remote has a list of the topics it may publish and read, and the bus refuses the rest** ([`grants.ts`](../../../contracts/src/grants.ts), and [contracts and grants](https://github.com/isoloop/isoloop/blob/main/docs/guide/contracts.md#grants) in the library's docs). It keeps the parts to their topics; it isn't a security boundary.

## The numbers

The [full summary](summary.md) has the timings, CPU, memory and counts of each test, at every size that test ran. The script sizes are in [`loaded.json`](loaded.json). The summary was made from the raw files by the runner as it is now, not as it was at `3612937`: the figures are the same, and it adds the frames of each page read and leaves out the sampled memory peaks at 1 and 10 MiB, which came from a few samples.

### The parse

| Parse, ms | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium, 1 MiB | 132 | 116 | 132 | 0 (−2 to 0) | +15 (+14 to +18) |
| Chromium, 10 MiB | 894 | 826 | 896 | −2 (−31 to +11) | +60 (+18 to +84) |
| Chromium, 60 MiB | 4,780 | 4,198 | 4,311 | −477 (−581 to −346) | +68 (+25 to +201) |
| Chromium, 200 MiB | 15,596 | 13,748 | 13,972 | −1,618 (−1,822 to −1,494) | +223 (+149 to +308) |
| Firefox, 1 MiB | 288 | 281 | 282 | −11 (−40 to +1) | −1 (−6 to +29) |
| Firefox, 10 MiB | 2,020 | 1,776 | 1,864 | −137 (−195 to −115) | +76 (−80 to +173) |
| Firefox, 60 MiB | 10,812 | 9,978 | 10,277 | −497 (−801 to −253) | +291 (−160 to +649) |
| Firefox, 200 MiB | 35,255 | 32,548 | 34,609 | −852 (−2,685 to −276) | +1,666 (+845 to +2,275) |

| First output row painted, ms | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium, 60 MiB | 85 | 77 | 82 | −6 (−18 to +2) | +3 (−1 to +7) |
| Chromium, 200 MiB | 84 | 86 | 84 | +1 (−16 to +5) | −2 (−17 to +5) |
| Firefox, 60 MiB | 130 | 138 | 150 | +19 (+5 to +32) | +16 (+9 to +43) |
| Firefox, 200 MiB | 122 | 136 | 152 | +21 (+18 to +32) | +16 (+2 to +28) |

### CPU and memory during the parse, Chromium

| Seconds of CPU per parse | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Main thread, 1 MiB | 0.10 | 0.06 | 0.06 | −0.04 (−0.05 to −0.04) | 0.00 (0.00 to +0.01) |
| Main thread, 10 MiB | 0.48 | 0.11 | 0.10 | −0.38 (−0.39 to −0.36) | −0.01 (−0.01 to 0.00) |
| Main thread, 60 MiB | 2.68 | 0.33 | 0.28 | −2.39 (−2.41 to −2.39) | −0.05 (−0.08 to −0.04) |
| Main thread, 200 MiB | 8.84 | 1.06 | 0.80 | −7.99 (−8.06 to −7.95) | −0.24 (−0.29 to −0.21) |
| All the page's threads, 1 MiB | 0.22 | 0.21 | 0.26 | +0.04 (+0.03 to +0.06) | +0.05 (+0.04 to +0.07) |
| All the page's threads, 10 MiB | 0.97 | 0.95 | 1.08 | +0.11 (+0.09 to +0.11) | +0.14 (+0.12 to +0.15) |
| All the page's threads, 60 MiB | 4.97 | 4.32 | 4.64 | −0.34 (−0.40 to −0.28) | +0.32 (+0.27 to +0.40) |
| All the page's threads, 200 MiB | 16.10 | 13.40 | 14.41 | −1.57 (−1.77 to −1.46) | +1.00 (+0.96 to +1.16) |

| The page's memory, MB | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Before the open (PSS), 200 MiB | 95 | 92 | 108 | +13 (+13 to +14) | +16 (+15 to +18) |
| Peak, the kernel's (RSS), 1 MiB | 180 | 172 | 190 | +10 (+9 to +11) | +19 (+17 to +20) |
| Peak, the kernel's (RSS), 10 MiB | 297 | 260 | 278 | −19 (−20 to −15) | +19 (+16 to +20) |
| Peak, the kernel's (RSS), 60 MiB | 305 | 261 | 278 | −26 (−29 to −26) | +17 (+16 to +19) |
| Peak, the kernel's (RSS), 200 MiB | 382 | 301 | 334 | −44 (−52 to −37) | +32 (+31 to +36) |
| Peak, sampled (PSS), 60 MiB | 247 | 201 | 223 | −25 (−29 to −20) | +21 (+14 to +28) |
| Peak, sampled (PSS), 200 MiB | 317 | 241 | 276 | −46 (−52 to −30) | +39 (+30 to +44) |

RSS counts shared memory in full and PSS counts the page's share of it, so the two peaks aren't compared with each other. A parse of 1 or 10 MiB is over before enough samples are taken, so it has the kernel's peak only.

### Typing during the parse

| From a key, painted, ms | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Error line, Chromium, 200 MiB, median | 7.8 | 9.1 | 28.3 | +20.4 (+19.5 to +20.9) | +19.3 (+18.8 to +19.9) |
| The page's next frame, Chromium, 200 MiB, median | 7.8 | 9.1 | 9.3 | +1.5 (+0.9 to +2.3) | +0.3 (+0.1 to +1.3) |
| Error line, Chromium, 200 MiB, 95th percentile | 16.9 | 16.8 | 35.8 | +18.9 (+18.7 to +19.6) | +18.9 (+18.6 to +19.5) |
| Error line, Chromium, 60 MiB, median | 9.0 | 8.9 | 28.2 | +19.1 (+18.7 to +20.8) | +19.4 (+17.5 to +20.1) |
| Error line, Firefox, 200 MiB, median | 3.5 | 3.3 | 11.5 | +7.9 (+7.5 to +8.6) | +8.2 (+7.2 to +8.9) |
| The page's next frame, Firefox, 200 MiB, median | 3.5 | 3.3 | 2.4 | −1.0 (−1.4 to −0.4) | −0.8 (−1.7 to −0.1) |
| Error line, Firefox, 200 MiB, 95th percentile | 9.1 | 7.6 | 19.4 | +10.7 (+9.4 to +11.1) | +11.9 (+11.3 to +13.2) |
| Error line, Firefox, 60 MiB, median | 3.5 | 3.5 | 11.6 | +7.9 (+7.7 to +8.8) | +8.2 (+7.3 to +9.4) |
| Error line, Firefox, 60 MiB, 95th percentile | 10.2 | 7.9 | 20.4 | +10.1 (+8.8 to +12.3) | +12.4 (+7.8 to +13.2) |

The error line is the one under the query box, which repeats the typed text and is drawn by the editor. The next frame is the first one the page paints after a key, whatever is in it. At 60 MiB in Chromium too few rounds have the 60 keys that a 95th percentile needs. Firefox draws a frame right after a key and Chromium waits for its next one, so compare the builds within a browser, not the browsers.

### Scrolling and page reads during the parse

| Page read painted, ms | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium, 200 MiB, median | 30.9 | 31.4 | 47.3 | +16.4 (+5.0 to +17.3) | +5.5 (+3.0 to +17.3) |
| Chromium, 200 MiB, 95th percentile | 52.6 | 62.7 | 66.6 | +14.1 (+3.2 to +14.6) | +4.2 (+2.2 to +18.3) |
| Chromium, 60 MiB, median | 31.5 [^three] | 32.2 | 48.7 | +18.7 (+16.8 to +20.4) [^three] | +16.6 (−9.5 to +18.3) |
| Firefox, 200 MiB, median | 43 | 46 | 68 | +26 (+23 to +38) | +22 (+21 to +35) |
| Firefox, 200 MiB, 95th percentile | 59 | 63 | 101 | +43 (+19 to +61) | +36 (+34 to +54) |
| Firefox, 60 MiB, median | 40 | 46 | 68 | +28 (+24 to +37) | +22 (+20 to +35) |

The +5.5 ms at 200 MiB in Chromium isn't 47.3 − 31.4: it's the median of five differences, one per round, and the rounds' medians [move in steps](#page-reads-in-frames).

[^three]: From 3 of the 5 rounds. The other two had fewer than the 20 page reads a median needs.

At 60 MiB a round in Chromium has only about 20 reads. Too few rounds there have the 60 that a 95th percentile needs: none in Chromium, and one of five in Firefox, in the Isoloop build only. So that figure is given at 200 MiB only.

| Frames while scrolling | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Late frames, Chromium, 200 MiB | 2.5% | 0.0% | 0.0% | −2.5 (−3.5 to −2.3) | 0.0 |
| Late frames, Chromium, 60 MiB | 2.2% | 0.7% | 0.0% | −2.2 (−2.8 to −1.1) | −0.7 (−0.8 to 0.0) |
| Late frames, Firefox, 200 MiB | 0.1% | 0.2% | 0.1% | 0.0 (−0.3 to +0.1) | −0.2 (−0.3 to −0.1) |
| Longest gap, Chromium, 200 MiB, ms | 40 | 24 | 20 | −19 (−32 to −14) | −3 (−4 to −2) |
| Longest gap, Chromium, 60 MiB, ms | 39 | 25 | 19 | −21 (−21 to −14) | −7 (−8 to −6) |
| Longest gap, Firefox, 200 MiB, ms | 29 | 28 | 27 | +1 (−6 to +6) | −2 (−10 to +4) |

A late frame comes more than 25 ms after the one before. A round has 130 to 550 frames in Chromium and 310 to 1,400 in Firefox, so one late frame is 0.2% to 0.8% of a round in Chromium and 0.1% to 0.3% in Firefox. That's too few frames to tell Isoloop's share of late frames from Native + worker's, or any two builds' in Firefox.

### A crash of the engine halfway through the file

| | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| To the new engine's first progress, Chromium, 60 MiB, ms | 352 | 440 | +88 (+87 to +92) |
| To the new engine's first progress, Chromium, 200 MiB, ms | 379 | 442 | +64 (+61 to +65) |
| To the new engine's first progress, Firefox, 60 MiB, ms | 398 | 485 | +82 (+71 to +105) |
| To the new engine's first progress, Firefox, 200 MiB, ms | 426 | 478 | +52 (+19 to +56) |
| Past the point of the crash, Chromium, 60 MiB, ms | 2,376 | 2,410 | +39 (−73 to +105) |
| Past the point of the crash, Chromium, 200 MiB, ms | 6,721 | 6,815 | +111 (+47 to +148) |
| Past the point of the crash, Firefox, 60 MiB, ms | 4,109 | 4,361 | +150 (−65 to +335) |
| Past the point of the crash, Firefox, 200 MiB, ms | 13,146 | 13,241 | +362 (−1,090 to +1,332) |
| Parsed again, Chromium, 200 MiB, MiB | 101.00 | 100.30 | −0.79 (−1.31 to +0.94) |

Both builds wait 250 ms before the first restart, and that's in the figures. The new engine starts from the last checkpoint, but reads the file again from its start for the lines it needs, about 30 MiB at 60 MiB and 100 MiB at 200 MiB. At 200 MiB in Chromium Isoloop passed the crash point later in every round, by 0.7% to 2.2%. At 60 MiB there, and at both sizes in Firefox, the rounds went both ways.

## Details

### When the page had the change

<details>
<summary>The same figures by when the page had the change, before it was painted</summary>

The native builds mostly change the page before a frame, which then has to come. Isoloop changes it inside a frame, which that same frame paints. So this time leaves out a native build's wait for its frame and has Isoloop's in it. The tables above use painted, which has both.

| Median, ms | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Key to the error line, Chromium, 60 MiB | 2.2 | 1.6 | 27.4 | +25.1 (+24.9 to +25.7) | +25.9 (+25.4 to +26.2) |
| Key to the error line, Chromium, 200 MiB | 2.1 | 1.6 | 27.3 | +25.2 (+24.9 to +25.6) | +25.7 (+25.6 to +26.1) |
| Key to the error line, Firefox, 60 MiB | 2.2 | 2.2 | 11.1 | +8.5 (+8.2 to +9.5) | +8.9 (+7.8 to +10.1) |
| Key to the error line, Firefox, 200 MiB | 2.2 | 2.1 | 10.8 | +8.4 (+8.1 to +9.0) | +8.7 (+7.6 to +9.2) |
| Page read, Chromium, 200 MiB | 29.8 | 30.3 | 46.9 | +17.0 (+5.8 to +18.1) | +14.8 (+5.9 to +18.2) |
| Page read, Firefox, 200 MiB | 38 | 40 | 68 | +29 (+29 to +43) | +28 (+28 to +40) |
| First output row, Chromium, 200 MiB | 74 | 70 | 74 | −2 (−16 to +13) | +4 (−4 to +5) |
| First output row, Firefox, 200 MiB | 114 | 121 | 142 | +22 (+18 to +35) | +19 (+10 to +24) |

The other sizes are in the [summary](summary.md).

</details>

### Typed text in frames

<details>
<summary>Why Isoloop's error line comes one frame later in Chromium</summary>

The page's next frame after a key is painted after 7.8 ms in Native, 9.1 ms in Native + worker and 9.3 ms in Isoloop (Chromium, 200 MiB). In Native and Native + worker the error line is in that frame, by the medians. In Isoloop it's painted 19 ms later, about one frame at 60 a second plus the work in the frame. In Firefox the next frame comes after 3.5, 3.3 and 2.4 ms, and Isoloop's error line about 9 ms after its own.

A page with no Isoloop shows the same extra frame with no work in the worker. On a page that keeps drawing frames, Chromium holds a worker's message back after a key until the next frame is drawn, so text that comes from a worker can be painted in the frame after that at the earliest. The test has an input, a worker that answers each key, and a running frame loop ([`reply-after-key.load.spec.ts`](../../e2e/reply-after-key.load.spec.ts)). As shipped, none of 60 answers reached the page in time for the key's own next frame. With its feature `DeferRendererTasksAfterInput` turned off, 55 to 60 of them did. That held in 32 runs, 24 of them with 12 at once. The test asserts fewer than 6 and more than 30.

That test covers one Chromium version (158), as Playwright ships it, headless, and was checked on a development machine, not on bench machine 1. The measured runs left the feature as shipped. The editor itself wasn't measured with the feature off, so this run doesn't show how much of Isoloop's 19 ms is that hold. In Firefox, Isoloop's cost is smaller, about 8 ms.

The query box waits 400 ms after the last key before it sends a valid query to the engine. That wait isn't in any figure here: the text typed is never a valid query, so nothing is sent.

</details>

### Page reads in frames

<details open>
<summary>Why a page read's median moves in steps of a frame</summary>

The test scrolls for a second, then makes ten jumps 100 ms apart, which is six frames at 60 a second, and starts over. So the ten jumps of a run fall at nearly the same point of a frame. A read ends at a frame, so its time is the wait for the first frame plus a whole number of frames, and it moves in steps of about 17 ms. Native in Chromium is looser: the middle half of its jumps came 11 to 17 ms before the next frame, against 13 to 14 ms in Isoloop and 15 to 17 ms in Native + worker. When about half of a round's reads take two frames and half take three, its median lands on one or the other: Isoloop's five rounds at 200 MiB in Chromium have medians of 36 to 38 ms (two rounds) or 47 to 48 ms (three rounds). It isn't only Isoloop in Chromium. Native + worker has one round at 45 ms among four near 31 ms, and Isoloop in Firefox has one at 81 ms among four near 68.

The shares show it without the steps. They count the page's own frames from when the jump was due to the frame that paints the rows, by one rule in every build, over all rounds:

| At 200 MiB | Page reads | 2 or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium, Native | 395 | 70% | 24% | 5% | 1% |
| Chromium, Native + worker | 356 | 61% | 34% | 4% | 1% |
| Chromium, Isoloop | 345 | 49% | 37% | 12% | 2% |
| Firefox, Native | 976 | 44% | 47% | 7% | 2% |
| Firefox, Native + worker | 884 | 23% | 56% | 19% | 3% |
| Firefox, Isoloop | 952 | 0% | 11% | 42% | 47% |

| At 60 MiB | Page reads | 2 or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium, Native | 101 | 70% | 22% | 5% | 3% |
| Chromium, Native + worker | 100 | 64% | 36% | 0% | 0% |
| Chromium, Isoloop | 106 | 47% | 38% | 12% | 3% |
| Firefox, Native | 265 | 44% | 54% | 2% | 0% |
| Firefox, Native + worker | 241 | 17% | 67% | 14% | 2% |
| Firefox, Isoloop | 269 | 0% | 9% | 54% | 37% |

In both browsers Isoloop's reads take more frames than the other builds'. In Chromium most reads take two or three frames in every build. In Firefox nine in ten of Isoloop's take four or more.

</details>

### Files, storage and what crosses the bus

<details>
<summary>The file hand-off, "Keep for later", "Generate logs" and the output's writer</summary>

- **Opening a file copies nothing.** The page hands the engine the file's handle: over the bus in Isoloop, with a `postMessage` in Native + worker and a call in Native. The engine then reads the bytes itself. Neither the hand-off nor the engine's first pass over the file has a figure of its own. The parse is that first pass. The parse time, the first progress and the first output row are all timed from when the file is chosen, so all three include the hand-off. First progress is the shortest, 29 to 36 ms in Chromium and 58 to 63 ms in Firefox. In Chromium the builds are a few milliseconds apart there, and not the same way at every size. In Firefox Isoloop's median is 1 to 5 ms later than the other two at every size. It was later in every round at 10 MiB against Native and at 60 MiB against Native + worker; in Firefox's other comparisons not every round went that way.
- **The bus carries records, not bulk data.** The file and the output go through the browser's private file storage (OPFS). What crosses the bus is the file's handle, the query, the progress and counts, the first 100 lines with errors, the checkpoints, and the pages the viewer asks for.
- **Writing the file to storage from the main thread** is the path this app doesn't take. The library's [earlier trial](https://github.com/isoloop/isoloop/blob/main/docs/plans/m9-spike-2.md) tried it.
- **The output's writer.** Native writes its output through a small worker, since the main thread has no synchronous file access. That adds one message each way for each write and each page of output. In Native + worker and Isoloop the engine is in a worker already and writes by itself.
- **"Keep for later" and "Generate logs" are in the Isoloop build only,** since both use the kernel. So they have no figures for the native builds:

| Isoloop, ms | 1 MiB | 10 MiB | 60 MiB | 200 MiB |
| --- | ---: | ---: | ---: | ---: |
| Keep for later, Chromium | 29 | 74 | 340 | 1,023 |
| Keep for later, Firefox | 59 | 129 | 355 | 998 |
| Generate logs, Chromium | 109 | 515 | 2,730 | 8,882 |
| Generate logs, Firefox | 159 | 496 | 2,443 | 8,092 |

</details>

### The two ways to read the counts

<details>
<summary><code>useWatch</code> and <code>useTopic</code> on <code>parse.stats</code></summary>

The engine sends its counts at most every 100 ms during the parse, and once more at its end, so about 10 records a second at most on a long parse. In this run it was 8.4 to 9.7 a second at 60 and 200 MiB. At that rate both readers get every record: each record came in a message of its own, the editor was handed every value, and none was missed in a gap.

| Records on the topic = values received = messages that brought them | 1 MiB | 10 MiB | 60 MiB | 200 MiB |
| --- | ---: | ---: | ---: | ---: |
| `useWatch`, Chromium | 2 | 9 | 41 | 129 |
| `useTopic`, Chromium | 2 | 9 | 41 | 130 |
| `useWatch`, Firefox | 3 | 18 | 98 | 289 |
| `useTopic`, Firefox | 3 | 16 | 87 | 300 |

The two readers were measured on separate pages, and the number of records follows how long each parse took. So this run shows no saving in messages for either. For a topic that changes far more often, see [the markets dashboard's figures](../../../../dashboards/markets/comparison/m8-w2-subs/README.md).

The editor reads progress and counts with a watcher because it needs only the newest value, and has it again after a restart. It reads errors with `subscribe`, because it needs each one. The topic keeps one record of the counts, so a subscriber that fell behind would miss some; none did here.

These pages ran on a build of their own. It's the Isoloop build with one line more, which opens the kernel's inspection feed to the page. No published build has that. The feed gave the values, and a script that counts messages gave the rest. No try was left out because the two disagreed (0 at every size, in both browsers). `useWatch` and the inspection feed are experimental.

</details>

### Scripts, and the topics' code in the native pages

<details>
<summary>What each build downloads</summary>

| | Native | Native + worker | Isoloop |
| --- | ---: | ---: | ---: |
| Script files | 17 | 17 | 27 |
| Bytes, minified | 879,947 | 881,442 | 1,147,329 |
| Bytes, gzipped | 268,740 | 269,356 | 360,035 |

All three builds load the same two remotes, and the remotes carry the definitions of the app's topics. The native pages load that code and build the topics' schemas with it, but never publish or read a topic. Its size, minified and not gzipped:

| Bytes | Editor remote | Engine remote | Both |
| --- | ---: | ---: | ---: |
| Zod | 90,788 | 90,580 | 181,368 |
| `@isoloop/bus` | 2,730 | 2,678 | 5,408 |
| `@isoloop/protocol` | 1,429 | 841 | 2,270 |

So the `@isoloop/*` code is 7,678 bytes and Zod is 181,368. That covers every script a native page loads from the two remotes, 14 of its 17. Three of the 14, 11,164 bytes together, have no source map, so what's in them isn't counted. The other three scripts are the page's own, which carry no Isoloop code. Without the topics' code a native page would be about 189 KB smaller before compression, so the gap to Isoloop would be wider.

The editor remote's build gives one of two outputs from the same sources, not always the same one. This run served the more common one (`Editor-CMnI2Mc0.js`). The other has one script more and about 1,500 more characters. [`loaded.json`](loaded.json) lists every script.

</details>

### Module Federation

<details>
<summary>What carries over into isolates, and what doesn't</summary>

- **Carries over:** loading remotes by URL, their versions, and `shared` modules, so remotes can use one download of Preact.
- **Doesn't:** state in a shared singleton. Each worker has its own copy of a shared module, so parts share state over the bus and not through a module. The memory before a file is open, 108 MB against 92 MB, has those copies in it and isn't split further.
- **Doesn't:** React DOM components as they are. A part in an isolate draws through an adapter, here Preact's.

The library's [Module Federation guide](https://github.com/isoloop/isoloop/blob/main/docs/guide/module-federation.md) has the rules and limits. `@isoloop/federation` is experimental.

</details>

### How it was measured, and its limits

<details>
<summary>The method, the sizes, the slow rounds and the security policy</summary>

[The runner's README](../README.md) explains each figure. [`run.json`](run.json) has the settings, and the folders beside it have every page's raw readings: 400 pages, none left out.

- **Headless browsers in a container,** Chromium 158.0.8127.18 and Firefox 159.0, one page at a time, each with a fresh profile. The window is 1400 × 900. A person's browser, with a screen and other tabs, will differ.
- **The sizes for typing, scrolling and crashing start at 60 MiB.** They were chosen after one trial round on the same machine. A key goes out about every 100 ms, so a 10 MiB parse, over in 0.9 s in Chromium, would give nine keys a round, and a median needs 20.
- **Typing** is timed from a key to the error line under the query box changing. **A page read** is timed from when a jump was due to when every row in view has its text.
- **Each round starts one build further along than the round before,** but five rounds can't give each of three builds each place equally often. Where all three run, Native went first in two rounds, Native + worker in two and Isoloop in one.
- **Some parses were slow, and the cause isn't known.** Of the 220 parses at 60 and 200 MiB in the parse, typing, scrolling and crash tests, 18 took over 8% longer than their cell's median: 8 in Isoloop, 5 in Native + worker and 5 in Native. 15 of the 18 were in rounds 3 and 4. They widen the ranges, most of all in Firefox, which has 12 of the 18. So the parse times in the typing, scrolling and crash passes aren't compared.
- **Firefox's clock** gives a page whole milliseconds, and Chromium's gives tenths.
- **CPU and memory are read in Chromium only.** They cover the page's process. The browser's own process, which does the storage work, used 2.2 to 2.3 s of CPU at 200 MiB in every build, and has no memory figure.
- **The security policy** in every measured run was `default-src 'self'; worker-src 'self' <remotes>; script-src 'self' <remotes>; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'`, sent as a header with the pages and their scripts, where `<remotes>` are the two origins the remotes are served from. On the site, which GitHub Pages hosts, the editor's pages and their workers run with no Content Security Policy: GitHub Pages can't send headers, and these pages carry no policy of their own. The library's [hosting guide](https://github.com/isoloop/isoloop/blob/main/docs/guide/hosting.md) says what to send on your own server.
- **Not measured: a crash of the bus's own worker.** No test here crashes the bus. In the measured build, an engine or editor that restarted after such a crash found no file and no query. The app has published them again since ([isoloop/web#517](https://github.com/isoloop/web/issues/517)).

</details>
