# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:56:38.218Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r3",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:own",
    "isoloop:one"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 43 ms | 31 ms |
| Main-thread CPU | 23% | 22% |
| CPU, all threads | 115% | 103% |
| Memory, first reading | 382 MB | 258 MB |
| Memory, first reading, after GC | 315 MB | 202 MB |
| First data | 847 ms | 454 ms |
| All widgets with data | 4425 ms | 4423 ms |
| Recovery after a 3 s block of the price chart | 3045 ms | 3148 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 5 | 0 |
| Typing (median of 5) | 93 ms | 81 ms |
| First data | 1774 ms | 617 ms |
| All widgets with data | 5745 ms | 4619 ms |
| Recovery after a 3 s block of the price chart | 3167 ms | 3092 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

