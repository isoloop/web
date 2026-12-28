# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:54:42.832Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2s/measured/pairs/r4",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:own",
    "isoloop:one",
    "mixed:teams"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 | 0 |
| Typing (median of 5) | 44 ms | 40 ms | 24 ms |
| Main-thread CPU | 23% | 21% | 21% |
| CPU, all threads | 115% | 100% | 107% |
| Memory, first reading | 382 MB | 250 MB | 282 MB |
| Memory, first reading, after GC | 314 MB | 203 MB | 229 MB |
| First data | 946 ms | 357 ms | 434 ms |
| All widgets with data | 4429 ms | 4436 ms | 4483 ms |
| Recovery after a 3 s block of the price chart | 3059 ms | 3102 ms | 3065 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 4 | 0 | 0 |
| Typing (median of 5) | 67 ms | 77 ms | 49 ms |
| First data | 1680 ms | 597 ms | 812 ms |
| All widgets with data | 5202 ms | 4568 ms | 4717 ms |
| Recovery after a 3 s block of the price chart | 3081 ms | 4052 ms | 3084 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

