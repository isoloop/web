# The editor’s three builds: summary

Medians over the rounds, with the lowest and the highest round when they differ. A difference is the Isoloop build’s figure minus the other’s in the same round: the median, then the lowest and the highest. "Too few" is under 20 samples in every round, 60 for a 95th percentile, or 10 for the sampled peak of memory. "3 of 5" after a figure: only 3 of the 5 rounds gave one, since the others stopped, were left out, weren’t reached or had too few samples. A build that stopped in a round that was left out for another reason is only under “Runs left out”, not by its figures. “On the page” is when the page’s DOM had the change, and “painted” when the browser was about to paint the frame that shows it.

## The parse alone

### chromium, 1 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 132 (129 to 134) | 116 (111 to 118) | 132 (130 to 132) | 0 (-2 to +0) | +15 (+14 to +18) |
| First progress shown, ms | 32 (31 to 34) | 30 (27 to 36) | 32 (30 to 32) | -2 (-4 to +1) | +1 (-4 to +5) |
| First output row on the page, ms | 73 (65 to 95) | 71 (58 to 88) | 81 (75 to 86) | +8 (-16 to +10) | +11 (-2 to +17) |
| First output row painted, ms | 84 (74 to 100) | 81 (68 to 107) | 84 (82 to 89) | +0 (-19 to +10) | +3 (-18 to +17) |
| Main thread busy, s | 0.10 | 0.06 (0.05 to 0.06) | 0.06 (0.05 to 0.06) | -0.04 (-0.05 to -0.04) | 0.00 (0.00 to +0.01) |
| CPU, all the page’s threads, s | 0.22 (0.21 to 0.22) | 0.21 (0.20 to 0.21) | 0.26 (0.25 to 0.27) | +0.04 (+0.03 to +0.06) | +0.05 (+0.04 to +0.07) |
| CPU, the browser’s own process, s | 0.04 (0.03 to 0.04) | 0.03 (0.03 to 0.04) | 0.03 (0.03 to 0.04) | 0.00 (-0.01 to +0.01) | 0.00 (-0.01 to +0.01) |
| CPU, other processes, s | 0.02 | 0.02 (0.02 to 0.03) | 0.02 (0.01 to 0.03) | 0.00 (-0.01 to +0.01) | 0.00 (-0.01 to +0.01) |
| Memory before the open (PSS), MB | 95 (95 to 96) | 92 (91 to 93) | 108 (108 to 109) | +13 (+12 to +14) | +16 (+16 to +17) |
| Peak memory, sampled (PSS), MB | too few | too few | too few | – | – |
| Peak memory, the kernel’s (RSS), MB | 180 (180 to 181) | 172 (171 to 172) | 190 (189 to 191) | +10 (+9 to +11) | +19 (+17 to +20) |

### chromium, 10 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 894 (870 to 898) | 826 (821 to 837) | 896 (839 to 905) | -2 (-31 to +11) | +60 (+18 to +84) |
| First progress shown, ms | 32 (31 to 37) | 29 (28 to 33) | 33 (29 to 35) | +0 (-4 to +2) | +4 (+0 to +6) |
| First output row on the page, ms | 72 (66 to 89) | 72 (70 to 80) | 82 (64 to 83) | +6 (-9 to +16) | +8 (-15 to +14) |
| First output row painted, ms | 82 (76 to 99) | 84 (79 to 89) | 85 (79 to 86) | -1 (-17 to +9) | +1 (-10 to +6) |
| Main thread busy, s | 0.48 (0.47 to 0.49) | 0.11 (0.11 to 0.12) | 0.10 (0.10 to 0.11) | -0.38 (-0.39 to -0.36) | -0.01 (-0.01 to 0.00) |
| CPU, all the page’s threads, s | 0.97 (0.97 to 0.99) | 0.95 (0.94 to 0.96) | 1.08 (1.06 to 1.10) | +0.11 (+0.09 to +0.11) | +0.14 (+0.12 to +0.15) |
| CPU, the browser’s own process, s | 0.15 (0.14 to 0.15) | 0.14 (0.14 to 0.15) | 0.14 | -0.01 (-0.01 to 0.00) | 0.00 (-0.01 to 0.00) |
| CPU, other processes, s | 0.05 (0.05 to 0.07) | 0.06 (0.05 to 0.06) | 0.06 (0.05 to 0.06) | 0.00 (-0.01 to +0.01) | 0.00 (-0.01 to +0.01) |
| Memory before the open (PSS), MB | 96 (94 to 96) | 92 (91 to 93) | 109 (108 to 109) | +13 (+12 to +14) | +17 (+15 to +18) |
| Peak memory, sampled (PSS), MB | too few | too few | too few | – | – |
| Peak memory, the kernel’s (RSS), MB | 297 (294 to 298) | 260 (259 to 262) | 278 (277 to 279) | -19 (-20 to -15) | +19 (+16 to +20) |

### chromium, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 4780 (4728 to 4803) | 4198 (4180 to 4244) | 4311 (4223 to 4385) | -477 (-581 to -346) | +68 (+25 to +201) |
| First progress shown, ms | 36 (30 to 36) | 33 (29 to 33) | 30 (29 to 32) | -4 (-6 to -0) | -2 (-4 to +3) |
| First output row on the page, ms | 74 (68 to 96) | 63 (60 to 70) | 79 (68 to 81) | +0 (-15 to +7) | +16 (-2 to +20) |
| First output row painted, ms | 85 (77 to 101) | 77 (76 to 83) | 82 (79 to 84) | -6 (-18 to +2) | +3 (-1 to +7) |
| Main thread busy, s | 2.68 (2.66 to 2.69) | 0.33 (0.32 to 0.35) | 0.28 (0.27 to 0.29) | -2.39 (-2.41 to -2.39) | -0.05 (-0.08 to -0.04) |
| CPU, all the page’s threads, s | 4.97 (4.94 to 5.00) | 4.32 (4.29 to 4.33) | 4.64 (4.59 to 4.69) | -0.34 (-0.40 to -0.28) | +0.32 (+0.27 to +0.40) |
| CPU, the browser’s own process, s | 0.72 (0.71 to 0.72) | 0.68 (0.68 to 0.69) | 0.69 (0.69 to 0.70) | -0.02 (-0.03 to -0.02) | +0.01 (0.00 to +0.02) |
| CPU, other processes, s | 0.22 (0.21 to 0.23) | 0.20 (0.19 to 0.22) | 0.19 (0.19 to 0.20) | -0.03 (-0.03 to -0.02) | 0.00 (-0.03 to 0.00) |
| Memory before the open (PSS), MB | 96 (95 to 97) | 92 (91 to 93) | 108 (108 to 109) | +12 (+11 to +14) | +16 (+15 to +17) |
| Peak memory, sampled (PSS), MB | 247 (243 to 253) | 201 (195 to 209) | 223 (218 to 225) | -25 (-29 to -20) | +21 (+14 to +28) |
| Peak memory, the kernel’s (RSS), MB | 305 (303 to 309) | 261 (260 to 262) | 278 (277 to 281) | -26 (-29 to -26) | +17 (+16 to +19) |

### chromium, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 15596 (15505 to 15794) | 13748 (13700 to 13874) | 13972 (13848 to 14122) | -1618 (-1822 to -1494) | +223 (+149 to +308) |
| First progress shown, ms | 35 (29 to 36) | 29 (28 to 32) | 31 (28 to 34) | -2 (-5 to +3) | +2 (+0 to +3) |
| First output row on the page, ms | 74 (67 to 97) | 70 (66 to 78) | 74 (67 to 81) | -2 (-16 to +13) | +4 (-4 to +5) |
| First output row painted, ms | 84 (78 to 100) | 86 (80 to 100) | 84 (80 to 86) | +1 (-16 to +5) | -2 (-17 to +5) |
| Main thread busy, s | 8.84 (8.75 to 8.86) | 1.06 (1.02 to 1.09) | 0.80 (0.80 to 0.85) | -7.99 (-8.06 to -7.95) | -0.24 (-0.29 to -0.21) |
| CPU, all the page’s threads, s | 16.10 (15.91 to 16.18) | 13.40 (13.26 to 13.47) | 14.41 (14.37 to 14.53) | -1.57 (-1.77 to -1.46) | +1.00 (+0.96 to +1.16) |
| CPU, the browser’s own process, s | 2.29 (2.29 to 2.31) | 2.20 (2.19 to 2.22) | 2.23 (2.20 to 2.24) | -0.07 (-0.09 to -0.06) | +0.02 (0.00 to +0.04) |
| CPU, other processes, s | 0.57 (0.55 to 0.58) | 0.50 (0.49 to 0.51) | 0.51 (0.50 to 0.52) | -0.05 (-0.08 to -0.04) | +0.02 (0.00 to +0.02) |
| Memory before the open (PSS), MB | 95 | 92 (91 to 93) | 108 (108 to 109) | +13 (+13 to +14) | +16 (+15 to +18) |
| Peak memory, sampled (PSS), MB | 317 (315 to 330) | 241 (232 to 244) | 276 (271 to 285) | -46 (-52 to -30) | +39 (+30 to +44) |
| Peak memory, the kernel’s (RSS), MB | 382 (370 to 385) | 301 (298 to 308) | 334 (333 to 339) | -44 (-52 to -37) | +32 (+31 to +36) |

### firefox, 1 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 288 (284 to 320) | 281 (255 to 292) | 282 (275 to 286) | -11 (-40 to +1) | -1 (-6 to +29) |
| First progress shown, ms | 60 (59 to 62) | 58 (56 to 61) | 61 (59 to 63) | +2 (-3 to +4) | +3 (-2 to +7) |
| First output row on the page, ms | 120 (109 to 131) | 124 (115 to 126) | 142 (135 to 149) | +15 (+14 to +38) | +16 (+11 to +32) |
| First output row painted, ms | 134 (122 to 146) | 142 (128 to 145) | 151 (142 to 158) | +11 (+8 to +32) | +6 (0 to +29) |

### firefox, 10 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 2020 (1966 to 2059) | 1776 (1731 to 1932) | 1864 (1801 to 1904) | -137 (-195 to -115) | +76 (-80 to +173) |
| First progress shown, ms | 60 (56 to 61) | 60 (56 to 85) | 62 (61 to 65) | +4 (+1 to +6) | +2 (-24 to +6) |
| First output row on the page, ms | 112 (106 to 128) | 120 (119 to 142) | 133 (128 to 151) | +22 (+5 to +39) | +13 (-9 to +32) |
| First output row painted, ms | 125 (121 to 142) | 137 (134 to 159) | 143 (135 to 161) | +14 (-3 to +36) | +4 (-16 to +27) |

### firefox, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 10812 (10404 to 11152) | 9978 (9702 to 10311) | 10277 (10151 to 10351) | -497 (-801 to -253) | +291 (-160 to +649) |
| First progress shown, ms | 62 (55 to 64) | 58 (54 to 60) | 63 (62 to 64) | +1 (0 to +8) | +4 (+3 to +10) |
| First output row on the page, ms | 116 (112 to 127) | 120 (100 to 120) | 140 (133 to 147) | +23 (+11 to +35) | +20 (+18 to +47) |
| First output row painted, ms | 130 (124 to 143) | 138 (113 to 139) | 150 (140 to 156) | +19 (+5 to +32) | +16 (+9 to +43) |

### firefox, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Parse, from the file’s open, ms | 35255 (34245 to 38065) | 32548 (31987 to 33838) | 34609 (33393 to 36070) | -852 (-2685 to -276) | +1666 (+845 to +2275) |
| First progress shown, ms | 61 (56 to 72) | 60 (59 to 62) | 62 (60 to 64) | 0 (-8 to +4) | +2 (-2 to +4) |
| First output row on the page, ms | 114 (106 to 128) | 121 (117 to 127) | 142 (132 to 146) | +22 (+18 to +35) | +19 (+10 to +24) |
| First output row painted, ms | 122 (117 to 138) | 136 (124 to 143) | 152 (138 to 156) | +21 (+18 to +32) | +16 (+2 to +28) |

## Typing during the parse

### chromium, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Keys measured | 52 (52 to 60) | 43 (42 to 45) | 44 (43 to 50) | -8 (-10 to -8) | +1 (+1 to +5) |
| Key to changed text on the page, median, ms | 2.2 (2.1 to 2.5) | 1.6 (1.5 to 1.7) | 27.4 (27.1 to 27.8) | +25.1 (+24.9 to +25.7) | +25.9 (+25.4 to +26.2) |
| Key to changed text on the page, 95th percentile, ms | 6.4, 1 of 5 | too few | too few | – | – |
| Key to changed text on the page, longest, ms | 24.3 (7.1 to 57.0) | 4.4 (3.8 to 5.8) | 35.3 (34.8 to 35.9) | +10.5 (-21.1 to +28.1) | +31.1 (+29.0 to +31.9) |
| Key to changed text painted, median, ms | 9.0 (7.6 to 9.5) | 8.9 (8.3 to 10.2) | 28.2 (27.7 to 28.5) | +19.1 (+18.7 to +20.8) | +19.4 (+17.5 to +20.1) |
| Key to changed text painted, 95th percentile, ms | 17.3, 1 of 5 | too few | too few | – | – |
| Key to changed text painted, longest, ms | 25.0 (18.3 to 57.8) | 17.4 (16.6 to 19.6) | 37.6 (35.6 to 42.6) | +10.6 (-20.3 to +24.3) | +20.3 (+16.0 to +26.0) |
| Key to the page’s next frame painted, median, ms | 9.0 (7.6 to 9.5) | 8.9 (8.3 to 10.2) | 9.9 (9.7 to 10.5) | +1.1 (+0.4 to +2.4) | +1.0 (+0.3 to +1.4) |
| Key to the page’s next frame painted, 95th percentile, ms | 17.3, 1 of 5 | too few | too few | – | – |
| Keys whose text never showed | 0 | 0 | 0 | 0 (0 to 0) | 0 (0 to 0) |
| Parse, from the file’s open, ms | 5184 (5111 to 5977) | 4246 (4199 to 4511) | 4366 (4273 to 4991) | -818 (-985 to -719) | +120 (+40 to +480) |

### chromium, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Keys measured | 168 (166 to 170) | 137 (136 to 139) | 141 (139 to 142) | -28 (-29 to -25) | +3 (+2 to +4) |
| Key to changed text on the page, median, ms | 2.1 (1.8 to 2.5) | 1.6 (1.5 to 1.6) | 27.3 (27.1 to 27.7) | +25.2 (+24.9 to +25.6) | +25.7 (+25.6 to +26.1) |
| Key to changed text on the page, 95th percentile, ms | 7.2 (6.6 to 7.8) | 2.8 (2.5 to 2.9) | 34.6 (34.6 to 34.9) | +27.5 (+27.0 to +28.3) | +32.0 (+31.7 to +32.1) |
| Key to changed text on the page, longest, ms | 20.3 (15.8 to 30.5) | 4.4 (4.1 to 5.8) | 35.9 (35.7 to 36.5) | +15.4 (+6.0 to +20.8) | +31.6 (+30.7 to +31.8) |
| Key to changed text painted, median, ms | 7.8 (7.4 to 8.5) | 9.1 (8.5 to 9.2) | 28.3 (27.8 to 28.6) | +20.4 (+19.5 to +20.9) | +19.3 (+18.8 to +19.9) |
| Key to changed text painted, 95th percentile, ms | 16.9 (16.1 to 17.2) | 16.8 (16.4 to 17.2) | 35.8 (35.7 to 36.0) | +18.9 (+18.7 to +19.6) | +18.9 (+18.6 to +19.5) |
| Key to changed text painted, longest, ms | 21.0 (18.2 to 31.3) | 17.7 (17.6 to 19.5) | 37.3 (36.9 to 37.9) | +15.8 (+5.9 to +19.5) | +19.5 (+18.4 to +19.8) |
| Key to the page’s next frame painted, median, ms | 7.8 (7.4 to 8.5) | 9.1 (8.5 to 9.2) | 9.3 (8.9 to 9.7) | +1.5 (+0.9 to +2.3) | +0.3 (+0.1 to +1.3) |
| Key to the page’s next frame painted, 95th percentile, ms | 16.9 (16.1 to 17.2) | 16.8 (16.4 to 17.2) | 16.9 (16.5 to 16.9) | -0.3 (-0.5 to +0.8) | +0.0 (-0.6 to +0.5) |
| Keys whose text never showed | 0 | 0 | 0 | 0 (0 to 0) | 0 (0 to 0) |
| Parse, from the file’s open, ms | 16753 (16590 to 16922) | 13675 (13537 to 13821) | 14022 (13838 to 14135) | -2797 (-2915 to -2522) | +301 (+224 to +393) |

### firefox, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Keys measured | 111 (108 to 113) | 100 (98 to 129) | 108 (102 to 117) | -2 (-10 to +4) | +2 (-20 to +19) |
| Key to changed text on the page, median, ms | 2.2 (1.6 to 2.7) | 2.2 (1.4 to 2.3) | 11.1 (10.1 to 11.5) | +8.5 (+8.2 to +9.5) | +8.9 (+7.8 to +10.1) |
| Key to changed text on the page, 95th percentile, ms | 6.5 (6.1 to 8.9) | 6.5 (4.7 to 7.1) | 19.1 (17.6 to 19.6) | +11.4 (+10.4 to +13.1) | +12.8 (+10.5 to +14.7) |
| Key to changed text on the page, longest, ms | 23.6 (9.5 to 39.6) | 11.5 (7.8 to 34.2) | 37.8 (32.9 to 47.0) | +23.5 (-3.9 to +28.3) | +23.8 (+12.8 to +29.9) |
| Key to changed text painted, median, ms | 3.5 (2.8 to 4.1) | 3.5 (2.7 to 3.7) | 11.6 (10.9 to 12.1) | +7.9 (+7.7 to +8.8) | +8.2 (+7.3 to +9.4) |
| Key to changed text painted, 95th percentile, ms | 10.2 (8.3 to 10.3) | 7.9 (7.2 to 10.8) | 20.4 (18.6 to 20.6) | +10.1 (+8.8 to +12.3) | +12.4 (+7.8 to +13.2) |
| Key to changed text painted, longest, ms | 26.4 (17.8 to 40.6) | 17.9 (16.1 to 35.2) | 39.8 (34.9 to 48.0) | +21.6 (-3.9 to +23.3) | +18.0 (+12.8 to +21.8) |
| Key to the page’s next frame painted, median, ms | 3.5 (2.8 to 4.1) | 3.5 (2.7 to 3.7) | 2.3 (1.5 to 2.5) | -1.4 (-1.8 to -0.5) | -1.2 (-2.2 to -0.3) |
| Key to the page’s next frame painted, 95th percentile, ms | 10.2 (8.3 to 10.3) | 7.9 (7.2 to 10.8) | 6.9 (5.2 to 9.2) | -3.4 (-4.5 to +0.9) | -1.0 (-5.6 to +1.4) |
| Keys whose text never showed | 0 | 0 | 0 | 0 (0 to 0) | 0 (0 to 0) |
| Parse, from the file’s open, ms | 11065 (10734 to 11237) | 9941 (9742 to 12841) | 10712 (10130 to 11682) | -191 (-1017 to +445) | +189 (-1967 to +1940) |

### firefox, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Keys measured | 369 (347 to 386) | 329 (327 to 347) | 348 (336 to 381) | -11 (-32 to -5) | +13 (+7 to +34) |
| Key to changed text on the page, median, ms | 2.2 (1.6 to 2.6) | 2.1 (1.8 to 2.6) | 10.8 (10.0 to 11.1) | +8.4 (+8.1 to +9.0) | +8.7 (+7.6 to +9.2) |
| Key to changed text on the page, 95th percentile, ms | 6.8 (5.6 to 7.0) | 4.8 (4.3 to 5.5) | 18.4 (18.1 to 19.0) | +12.2 (+11.4 to +12.5) | +14.0 (+12.9 to +14.2) |
| Key to changed text on the page, longest, ms | 17.1 (11.0 to 18.1) | 9.0 (7.9 to 35.2) | 56.6 (52.0 to 66.0) | +44.4 (+35.0 to +48.7) | +44.2 (+22.2 to +58.1) |
| Key to changed text painted, median, ms | 3.5 (2.8 to 3.8) | 3.3 (3.0 to 3.8) | 11.5 (10.8 to 12.1) | +7.9 (+7.5 to +8.6) | +8.2 (+7.2 to +8.9) |
| Key to changed text painted, 95th percentile, ms | 9.1 (8.0 to 10.1) | 7.6 (6.9 to 7.7) | 19.4 (18.9 to 20.2) | +10.7 (+9.4 to +11.1) | +11.9 (+11.3 to +13.2) |
| Key to changed text painted, longest, ms | 19.1 (12.6 to 24.3) | 18.8 (13.4 to 36.2) | 56.6 (52.0 to 67.0) | +37.4 (+33.2 to +44.0) | +36.9 (+22.2 to +51.1) |
| Key to the page’s next frame painted, median, ms | 3.5 (2.8 to 3.8) | 3.3 (3.0 to 3.8) | 2.4 (1.9 to 3.1) | -1.0 (-1.4 to -0.4) | -0.8 (-1.7 to -0.1) |
| Key to the page’s next frame painted, 95th percentile, ms | 9.1 (8.0 to 10.1) | 7.6 (6.9 to 7.7) | 7.8 (6.9 to 14.1) | -1.1 (-2.3 to +4.5) | +0.3 (-0.7 to +6.4) |
| Keys whose text never showed | 0 | 0 | 0 | 0 (0 to 0) | 0 (0 to 0) |
| Parse, from the file’s open, ms | 36864 (34616 to 38603) | 32832 (32630 to 34679) | 34800 (33591 to 38065) | -1025 (-3124 to -538) | +1364 (+769 to +3386) |

## Scrolling and page reads during the parse

### chromium, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frames measured | 179 (175 to 182) | 135 (133 to 141) | 149 (141 to 183) | -31 (-36 to +1) | +13 (+6 to +42) |
| Late frames (over 25 ms), % | 2.2 (1.1 to 2.8) | 0.7 (0.0 to 0.8) | 0.0 | -2.2 (-2.8 to -1.1) | -0.7 (-0.8 to 0.0) |
| Longest time between frames, ms | 39 (32 to 40) | 25 (25 to 26) | 19 (18 to 19) | -21 (-21 to -14) | -7 (-8 to -6) |
| Page reads measured | 20 (19 to 23) | 20 | 20 (20 to 26) | +1 (0 to +3) | 0 (0 to +6) |
| Page read, rows on the page, median, ms | 30.3 (27.5 to 31.1), 3 of 5 | 31.4 (31.2 to 33.9) | 48.3 (37.4 to 49.8) | +19.3 (+17.2 to +22.3), 3 of 5 | +17.1 (+3.5 to +18.4) |
| Page read, rows on the page, 95th percentile, ms | too few | too few | too few | – | – |
| Page read, rows painted, median, ms | 31.5 (30.1 to 31.9), 3 of 5 | 32.2 (32.1 to 47.7) | 48.7 (38.2 to 50.5) | +18.7 (+16.8 to +20.4), 3 of 5 | +16.6 (-9.5 to +18.3) |
| Page read, rows painted, 95th percentile, ms | too few | too few | too few | – | – |
| Parse, from the file’s open, ms | 5025 (4947 to 5485) | 4279 (4258 to 4380) | 4510 (4380 to 5644) | -523 (-608 to +159) | +212 (+101 to +1265) |

How many of the page’s own frames a page read took, from when the jump was due to the frame that paints the rows, over all rounds:

| Build | Page reads | 2 frames or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 101 | 70% | 22% | 5% | 3% |
| Native + worker | 100 | 64% | 36% | 0% | 0% |
| Isoloop | 106 | 47% | 38% | 12% | 3% |

### chromium, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frames measured | 519 (510 to 547) | 427 (427 to 488) | 457 (454 to 477) | -65 (-74 to -38) | +27 (-14 to +30) |
| Late frames (over 25 ms), % | 2.5 (2.3 to 3.5) | 0.0 | 0.0 | -2.5 (-3.5 to -2.3) | 0.0 (0.0 to 0.0) |
| Longest time between frames, ms | 40 (35 to 53) | 24 | 20 (19 to 22) | -19 (-32 to -14) | -3 (-4 to -2) |
| Page reads measured | 79 (77 to 80) | 68 (68 to 77) | 69 (68 to 70) | -10 (-12 to -8) | +1 (-9 to +2) |
| Page read, rows on the page, median, ms | 29.8 (29.2 to 30.5) | 30.3 (29.3 to 32.5) | 46.9 (35.6 to 47.5) | +17.0 (+5.8 to +18.1) | +14.8 (+5.9 to +18.2) |
| Page read, rows on the page, 95th percentile, ms | 50.9 (45.7 to 57.9) | 49.5 (42.3 to 52.1) | 65.8 (63.9 to 66.1) | +14.7 (+6.0 to +20.2) | +16.6 (+13.5 to +21.8) |
| Page read, rows painted, median, ms | 30.9 (30.7 to 31.7) | 31.4 (30.8 to 45.0) | 47.3 (36.4 to 48.1) | +16.4 (+5.0 to +17.3) | +5.5 (+3.0 to +17.3) |
| Page read, rows painted, 95th percentile, ms | 52.6 (51.1 to 61.1) | 62.7 (47.6 to 63.7) | 66.6 (64.3 to 66.9) | +14.1 (+3.2 to +14.6) | +4.2 (+2.2 to +18.3) |
| Parse, from the file’s open, ms | 16681 (16534 to 17377) | 14138 (14027 to 15902) | 14763 (14611 to 14986) | -2070 (-2436 to -1637) | +476 (-961 to +667) |

How many of the page’s own frames a page read took, from when the jump was due to the frame that paints the rows, over all rounds:

| Build | Page reads | 2 frames or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 395 | 70% | 24% | 5% | 1% |
| Native + worker | 356 | 61% | 34% | 4% | 1% |
| Isoloop | 345 | 49% | 37% | 12% | 2% |

### firefox, 60 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frames measured | 365 (365 to 391) | 346 (310 to 346) | 366 (354 to 403) | 0 (-11 to +12) | +22 (+8 to +66) |
| Late frames (over 25 ms), % | 0.3 (0.3 to 0.8) | 0.3 (0.0 to 0.7) | 0.3 (0.0 to 0.7) | 0.0 (-0.6 to +0.5) | 0.0 (-0.4 to +0.4) |
| Longest time between frames, ms | 29 (26 to 34) | 26 (22 to 28) | 27 (24 to 29) | -2 (-5 to -1) | +1 (-1 to +5) |
| Page reads measured | 52 (51 to 57) | 48 (47 to 49) | 52 (49 to 60) | 0 (-3 to +6) | +3 (0 to +12) |
| Page read, rows on the page, median, ms | 38.0 (35.0 to 40.0) | 41.0 (39.0 to 45.0) | 68.0 (67.0 to 82.0) | +30.0 (+29.0 to +42.0) | +27.0 (+23.0 to +37.0) |
| Page read, rows on the page, 95th percentile, ms | too few | too few | 102.0, 1 of 5 | – | – |
| Page read, rows painted, median, ms | 40.0 (38.0 to 45.0) | 46.0 (46.0 to 47.0) | 68.0 (67.0 to 82.0) | +28.0 (+24.0 to +37.0) | +22.0 (+20.0 to +35.0) |
| Page read, rows painted, 95th percentile, ms | too few | too few | 102.0, 1 of 5 | – | – |
| Parse, from the file’s open, ms | 11547 (11342 to 12583) | 10830 (10219 to 10835) | 11387 (10983 to 12832) | -267 (-564 to +766) | +1168 (+153 to +2154) |

How many of the page’s own frames a page read took, from when the jump was due to the frame that paints the rows, over all rounds:

| Build | Page reads | 2 frames or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 265 | 44% | 54% | 2% | 0% |
| Native + worker | 241 | 17% | 67% | 14% | 2% |
| Isoloop | 269 | 0% | 9% | 54% | 37% |

### firefox, 200 MiB, 5 rounds

| Figure | Native | Native + worker | Isoloop | Isoloop − Native | Isoloop − Native + worker |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frames measured | 1168 (1159 to 1401) | 1097 (1035 to 1260) | 1166 (1098 to 1364) | -61 (-177 to +196) | +104 (-84 to +207) |
| Late frames (over 25 ms), % | 0.1 (0.0 to 0.4) | 0.2 (0.2 to 0.3) | 0.1 (0.0 to 0.1) | -0.0 (-0.3 to +0.1) | -0.2 (-0.3 to -0.1) |
| Longest time between frames, ms | 29 (25 to 30) | 28 (26 to 40) | 27 (24 to 35) | +1 (-6 to +6) | -2 (-10 to +4) |
| Page reads measured | 184 (180 to 217) | 169 (161 to 196) | 186 (177 to 218) | -5 (-27 to +34) | +16 (-8 to +30) |
| Page read, rows on the page, median, ms | 38.0 (37.0 to 41.0) | 40.0 (39.0 to 41.0) | 68.0 (67.0 to 81.0) | +29.0 (+29.0 to +43.0) | +28.0 (+28.0 to +40.0) |
| Page read, rows on the page, 95th percentile, ms | 54.0 (50.0 to 82.0) | 58.0 (57.0 to 64.0) | 101.0 (99.0 to 120.0) | +45.0 (+19.0 to +67.0) | +41.0 (+38.0 to +56.0) |
| Page read, rows painted, median, ms | 43.0 (38.0 to 45.0) | 46.0 | 68.0 (67.0 to 81.0) | +26.0 (+23.0 to +38.0) | +22.0 (+21.0 to +35.0) |
| Page read, rows painted, 95th percentile, ms | 59.0 (51.0 to 82.0) | 63.0 (63.0 to 67.0) | 101.0 (99.0 to 120.0) | +43.0 (+19.0 to +61.0) | +36.0 (+34.0 to +54.0) |
| Parse, from the file’s open, ms | 38519 (37545 to 45985) | 35439 (33665 to 41311) | 38774 (36467 to 45572) | -1126 (-5849 to +7053) | +3978 (-2342 to +6960) |

How many of the page’s own frames a page read took, from when the jump was due to the frame that paints the rows, over all rounds:

| Build | Page reads | 2 frames or fewer | 3 frames | 4 frames | 5 or more |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native | 976 | 44% | 47% | 7% | 2% |
| Native + worker | 884 | 23% | 56% | 19% | 3% |
| Isoloop | 952 | 0% | 11% | 42% | 47% |

## The engine crashes during the parse

### chromium, 60 MiB, 5 rounds

| Figure | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Parsed at the crash, % of the file | 51.2 (50.4 to 52.8) | 51.1 (50.7 to 52.9) | -0.4 (-1.8 to +2.5) |
| Crash to the new engine’s first progress, ms | 352 (350 to 353) | 440 (440 to 441) | +88 (+87 to +92) |
| Crash to past the crash point, ms | 2376 (2288 to 2398) | 2410 (2325 to 2415) | +39 (-73 to +105) |
| Parsed again, MiB | 30.73 (30.23 to 31.70) | 30.63 (30.42 to 31.71) | -0.26 (-1.07 to +1.48) |
| Parse, from the file’s open, ms | 6481 (6449 to 6509) | 6635 (6501 to 6852) | +180 (+20 to +377) |

### chromium, 200 MiB, 5 rounds

| Figure | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Parsed at the crash, % of the file | 50.5 (50.0 to 50.8) | 50.1 (50.0 to 50.5) | -0.4 (-0.7 to +0.5) |
| Crash to the new engine’s first progress, ms | 379 (377 to 380) | 442 (439 to 444) | +64 (+61 to +65) |
| Crash to past the crash point, ms | 6721 (6704 to 6766) | 6815 (6775 to 6865) | +111 (+47 to +148) |
| Parsed again, MiB | 101.00 (100.00 to 101.61) | 100.30 (100.00 to 100.94) | -0.79 (-1.31 to +0.94) |
| Parse, from the file’s open, ms | 20600 (20288 to 21578) | 20733 (20462 to 20767) | +24 (-833 to +479) |

### firefox, 60 MiB, 5 rounds

| Figure | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Parsed at the crash, % of the file | 50.3 (50.0 to 50.8) | 50.3 (50.0 to 51.0) | +0.2 (-0.8 to +0.5) |
| Crash to the new engine’s first progress, ms | 398 (396 to 410) | 485 (476 to 502) | +82 (+71 to +105) |
| Crash to past the crash point, ms | 4109 (4050 to 4372) | 4361 (4259 to 4385) | +150 (-65 to +335) |
| Parsed again, MiB | 30.20 (30.00 to 30.48) | 30.18 (30.00 to 30.61) | +0.12 (-0.48 to +0.28) |
| Parse, from the file’s open, ms | 14440 (13731 to 15530) | 14718 (14302 to 16680) | +571 (-941 to +2722) |

### firefox, 200 MiB, 5 rounds

| Figure | Native + worker | Isoloop | Isoloop − Native + worker |
| --- | ---: | ---: | ---: |
| Parsed at the crash, % of the file | 50.1 (50.0 to 50.2) | 50.2 (50.0 to 50.3) | +0.0 (-0.0 to +0.2) |
| Crash to the new engine’s first progress, ms | 426 (426 to 459) | 478 (476 to 483) | +52 (+19 to +56) |
| Crash to past the crash point, ms | 13146 (12743 to 14331) | 13241 (12969 to 14795) | +362 (-1090 to +1332) |
| Parsed again, MiB | 100.20 (100.00 to 100.40) | 100.35 (100.00 to 100.50) | +0.04 (-0.05 to +0.33) |
| Parse, from the file’s open, ms | 48114 (45060 to 50239) | 49466 (45894 to 49786) | +372 (-655 to +1672) |

## `useWatch` and `useTopic` on `parse.stats`

### chromium, 1 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 2 | 2 | 0 (0 to 0) |
| Values the reader received (the inspection feed) | 2 | 2 | 0 (0 to 0) |
| Messages that brought them | 2 | 2 | 0 (0 to 0) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 2 | 2 | 0 (0 to 0) |
| Messages all threads posted, from the open to 0.7 s after the parse | 92 (91 to 92) | 93 (91 to 95) | +1 (-1 to +4) |
| … of type `beat` | 25 (24 to 26) | 25 (24 to 27) | 0 (-1 to +3) |
| … of type `commits` | 11 | 11 | 0 (0 to 0) |
| … of type `deliver` | 10 | 12 | +2 (+2 to +2) |
| … of type `metrics` | 1 | 1 | 0 (0 to 0) |
| … of type `other` | 10 (9 to 10) | 10 (9 to 10) | 0 (-1 to +1) |
| … of type `patch` | 9 | 10 | +1 (+1 to +1) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 2 | 2 | 0 (0 to 0) |
| … of type `reply` | 3 | 3 | 0 (0 to 0) |
| … of type `request` | 3 | 3 | 0 (0 to 0) |
| … of type `result` | 7 | 7 | 0 (0 to 0) |
| … of type `results` | 2 | 2 | 0 (0 to 0) |
| … of type `view` | 8 | 6 | -2 (-2 to -2) |

### chromium, 10 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 9 | 9 | 0 (0 to 0) |
| Values the reader received (the inspection feed) | 9 | 9 | 0 (0 to 0) |
| Messages that brought them | 9 | 9 | 0 (0 to 0) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 9 | 9 | 0 (0 to 0) |
| Messages all threads posted, from the open to 0.7 s after the parse | 273 (271 to 274) | 277 (271 to 287) | +3 (-1 to +16) |
| … of type `beat` | 46 (45 to 48) | 48 (46 to 49) | +2 (0 to +3) |
| … of type `commits` | 59 (59 to 61) | 57 | -2 (-4 to -2) |
| … of type `deliver` | 37 | 46 (46 to 48) | +9 (+9 to +11) |
| … of type `metrics` | 1 | 1 | 0 (0 to 0) |
| … of type `other` | 25 | 25 | 0 (0 to 0) |
| … of type `patch` | 36 | 40 (37 to 41) | +4 (+1 to +5) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 9 | 9 | 0 (0 to 0) |
| … of type `reply` | 3 | 3 (3 to 5) | 0 (0 to +2) |
| … of type `request` | 3 | 3 (3 to 5) | 0 (0 to +2) |
| … of type `result` | 7 | 7 (7 to 11) | 0 (0 to +4) |
| … of type `results` | 9 | 9 | 0 (0 to 0) |
| … of type `view` | 36 | 27 | -9 (-9 to -9) |

### chromium, 60 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| Values the reader received (the inspection feed) | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| Messages that brought them | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| Messages all threads posted, from the open to 0.7 s after the parse | 1117 (1095 to 1124) | 1103 (1099 to 1125) | -14 (-19 to +30) |
| … of type `beat` | 150 (147 to 151) | 150 (148 to 151) | +1 (-3 to +3) |
| … of type `commits` | 283 (277 to 284) | 266 (259 to 273) | -18 (-23 to -7) |
| … of type `deliver` | 161 (157 to 163) | 202 (201 to 206) | +42 (+39 to +47) |
| … of type `metrics` | 5 | 5 | 0 (0 to 0) |
| … of type `other` | 96 (94 to 96) | 96 (94 to 96) | 0 (-2 to +2) |
| … of type `patch` | 160 (156 to 162) | 166 (164 to 170) | +6 (+2 to +12) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| … of type `reply` | 3 (3 to 5) | 5 (3 to 5) | +2 (-2 to +2) |
| … of type `request` | 3 (3 to 5) | 5 (3 to 5) | +2 (-2 to +2) |
| … of type `result` | 7 (7 to 11) | 11 (7 to 11) | +4 (-4 to +4) |
| … of type `results` | 41 (40 to 41) | 41 (40 to 41) | 0 (-1 to +1) |
| … of type `view` | 164 (160 to 164) | 123 (120 to 123) | -41 (-44 to -37) |

### chromium, 200 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| Values the reader received (the inspection feed) | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| Messages that brought them | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| Messages all threads posted, from the open to 0.7 s after the parse | 3384 (3372 to 3404) | 3393 (3352 to 3445) | +21 (-32 to +41) |
| … of type `beat` | 438 (436 to 439) | 438 (434 to 445) | 0 (-2 to +6) |
| … of type `commits` | 879 (874 to 895) | 855 (845 to 868) | -25 (-33 to -20) |
| … of type `deliver` | 487 (484 to 489) | 623 (615 to 629) | +135 (+127 to +144) |
| … of type `metrics` | 14 | 14 (14 to 15) | 0 (0 to +1) |
| … of type `other` | 290 (289 to 291) | 293 (287 to 296) | +4 (-2 to +5) |
| … of type `patch` | 486 (483 to 489) | 507 (503 to 516) | +21 (+14 to +32) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| … of type `reply` | 5 (3 to 5) | 3 (3 to 5) | 0 (-2 to 0) |
| … of type `request` | 5 (3 to 5) | 3 (3 to 5) | 0 (-2 to 0) |
| … of type `result` | 11 (7 to 11) | 7 (7 to 11) | 0 (-4 to 0) |
| … of type `results` | 129 (128 to 129) | 130 (128 to 131) | +2 (0 to +2) |
| … of type `view` | 516 (512 to 516) | 390 (384 to 393) | -123 (-129 to -122) |

### firefox, 1 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| Values the reader received (the inspection feed) | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| Messages that brought them | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| Messages all threads posted, from the open to 0.7 s after the parse | 121 (119 to 154) | 117 (117 to 122) | -4 (-37 to +3) |
| … of type `beat` | 30 (30 to 34) | 30 (30 to 32) | 0 (-4 to +2) |
| … of type `commits` | 19 (19 to 24) | 17 (17 to 21) | -2 (-7 to +2) |
| … of type `deliver` | 13 (13 to 18) | 16 | +3 (-2 to +3) |
| … of type `metrics` | 1 | 1 | 0 (0 to 0) |
| … of type `other` | 12 (12 to 14) | 12 | 0 (-2 to 0) |
| … of type `patch` | 12 (12 to 17) | 12 (12 to 13) | 0 (-5 to +1) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| … of type `reply` | 3 (3 to 5) | 3 | 0 (-2 to 0) |
| … of type `request` | 3 (3 to 5) | 3 | 0 (-2 to 0) |
| … of type `result` | 7 (7 to 11) | 7 | 0 (-4 to 0) |
| … of type `results` | 3 (3 to 4) | 3 | 0 (-1 to 0) |
| … of type `view` | 12 (12 to 16) | 9 | -3 (-7 to -3) |

### firefox, 10 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| Values the reader received (the inspection feed) | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| Messages that brought them | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| Messages all threads posted, from the open to 0.7 s after the parse | 494 (468 to 512) | 453 (450 to 455) | -44 (-59 to -13) |
| … of type `beat` | 79 (78 to 81) | 75 (74 to 75) | -4 (-6 to -3) |
| … of type `commits` | 112 (108 to 120) | 108 (107 to 111) | -3 (-12 to +3) |
| … of type `deliver` | 64 (61 to 67) | 74 | +10 (+7 to +13) |
| … of type `metrics` | 2 | 2 | 0 (0 to 0) |
| … of type `other` | 46 (43 to 48) | 41 (40 to 41) | -5 (-7 to -2) |
| … of type `patch` | 63 (60 to 66) | 58 (58 to 59) | -5 (-8 to -2) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| … of type `reply` | 3 (3 to 5) | 3 | 0 (-2 to 0) |
| … of type `request` | 3 (3 to 5) | 3 | 0 (-2 to 0) |
| … of type `result` | 7 (7 to 11) | 7 | 0 (-4 to 0) |
| … of type `results` | 18 (17 to 19) | 16 | -2 (-3 to -1) |
| … of type `view` | 72 (68 to 76) | 48 | -24 (-28 to -20) |

### firefox, 60 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| Values the reader received (the inspection feed) | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| Messages that brought them | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| Messages all threads posted, from the open to 0.7 s after the parse | 2469 (2270 to 2494) | 2263 (2233 to 2309) | -205 (-256 to +39) |
| … of type `beat` | 334 (323 to 339) | 318 (311 to 323) | -18 (-20 to 0) |
| … of type `commits` | 628 (585 to 645) | 589 (578 to 601) | -39 (-67 to +16) |
| … of type `deliver` | 334 (304 to 337) | 388 (384 to 396) | +54 (+50 to +92) |
| … of type `metrics` | 11 | 11 (10 to 11) | 0 (-1 to 0) |
| … of type `other` | 223 (202 to 225) | 200 (197 to 204) | -23 (-25 to +2) |
| … of type `patch` | 336 (303 to 337) | 309 (301 to 315) | -25 (-35 to +12) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| … of type `reply` | 3 | 3 | 0 (0 to 0) |
| … of type `request` | 3 | 3 | 0 (0 to 0) |
| … of type `result` | 7 | 7 | 0 (0 to 0) |
| … of type `results` | 98 (88 to 99) | 87 (86 to 89) | -11 (-12 to +1) |
| … of type `view` | 392 (352 to 396) | 261 (258 to 267) | -131 (-135 to -85) |

### firefox, 200 MiB, 5 rounds

Tries left out because the feed and the counting script disagreed: 0.

| Figure | `useWatch` | `useTopic` | `useTopic` − `useWatch` |
| --- | ---: | ---: | ---: |
| Records published on the topic | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| Values the reader received (the inspection feed) | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| Messages that brought them | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| Records missed in gaps | 0 | 0 | 0 (0 to 0) |
| Furthest behind, records | – | 0 | – |
| Values the editor was handed | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| Messages all threads posted, from the open to 0.7 s after the parse | 7297 (7250 to 7524) | 7591 (7282 to 7828) | +304 (-136 to +375) |
| … of type `beat` | 1010 (1006 to 1039) | 1034 (996 to 1037) | +15 (-14 to +28) |
| … of type `commits` | 1931 (1903 to 1965) | 1965 (1924 to 2053) | +34 (-15 to +109) |
| … of type `deliver` | 971 (962 to 1001) | 1304 (1248 to 1344) | +333 (+257 to +349) |
| … of type `metrics` | 34 (34 to 35) | 35 (34 to 35) | +1 (0 to +1) |
| … of type `other` | 648 (645 to 671) | 674 (644 to 694) | +26 (-22 to +29) |
| … of type `patch` | 971 (966 to 1005) | 1050 (993 to 1101) | +79 (-6 to +105) |
| … of type `publish` | 1 | 1 | 0 (0 to 0) |
| … of type `publishes` | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| … of type `reply` | 3 | 3 (3 to 5) | 0 (0 to +2) |
| … of type `request` | 3 | 3 (3 to 5) | 0 (0 to +2) |
| … of type `result` | 7 | 7 (7 to 11) | 0 (0 to +4) |
| … of type `results` | 289 (286 to 299) | 300 (286 to 310) | +11 (-11 to +14) |
| … of type `view` | 1156 (1144 to 1196) | 900 (857 to 930) | -258 (-332 to -246) |

## Keep and generate

### chromium, 1 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 29 (27 to 31) |
| “Generate logs”, ms | 109 (106 to 109) |

### chromium, 10 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 74 (73 to 77) |
| “Generate logs”, ms | 515 (511 to 519) |

### chromium, 60 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 340 (323 to 350) |
| “Generate logs”, ms | 2730 (2714 to 2772) |

### chromium, 200 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 1023 (1008 to 1033) |
| “Generate logs”, ms | 8882 (8798 to 8918) |

### firefox, 1 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 59 (57 to 62) |
| “Generate logs”, ms | 159 (159 to 161) |

### firefox, 10 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 129 (105 to 130) |
| “Generate logs”, ms | 496 (490 to 498) |

### firefox, 60 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 355 (352 to 360) |
| “Generate logs”, ms | 2443 (2407 to 2458) |

### firefox, 200 MiB, 5 rounds

| Figure | Isoloop |
| --- | ---: |
| “Keep for later”, ms | 998 (958 to 1010) |
| “Generate logs”, ms | 8092 (7698 to 8214) |

## Runs left out

None.
