# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T02:15:36.159Z",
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
| Typing (median of 5) | 18 ms | 42 ms | 39 ms |
| Main-thread CPU | 23% | 22% | 22% |
| CPU, all threads | 113% | 104% | 104% |
| Memory, first reading | 374 MB | 250 MB | 279 MB |
| Memory, first reading, after GC | 312 MB | 202 MB | 235 MB |
| First data | 940 ms | 357 ms | 499 ms |
| All widgets with data | 4435 ms | 4432 ms | 4497 ms |
| Recovery after a 3 s block of the price chart | 3057 ms | 3088 ms | 3097 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 4 | 3 | 1 |
| Typing (median of 5) | 76 ms | 77 ms | 47 ms |
| First data | 1830 ms | 632 ms | 843 ms |
| All widgets with data | 5278 ms | 4548 ms | 4755 ms |
| Recovery after a 3 s block of the price chart | 3070 ms | 3982 ms | 3099 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

