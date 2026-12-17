# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T02:08:39.846Z",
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
    "out": "comparison/w2s/measured/pairs/r5",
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
| Typing (median of 5) | 42 ms | 41 ms | 41 ms |
| Main-thread CPU | 23% | 23% | 22% |
| CPU, all threads | 115% | 103% | 105% |
| Memory, first reading | 378 MB | 249 MB | 277 MB |
| Memory, first reading, after GC | 313 MB | 201 MB | 229 MB |
| First data | 925 ms | 407 ms | 409 ms |
| All widgets with data | 4565 ms | 4444 ms | 4482 ms |
| Recovery after a 3 s block of the price chart | 3053 ms | 3087 ms | 3074 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 3 | 0 | 0 |
| Typing (median of 5) | 76 ms | 70 ms | 51 ms |
| First data | 1787 ms | 706 ms | 854 ms |
| All widgets with data | 5762 ms | 4586 ms | 4636 ms |
| Recovery after a 3 s block of the price chart | 3103 ms | 3107 ms | 3096 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

