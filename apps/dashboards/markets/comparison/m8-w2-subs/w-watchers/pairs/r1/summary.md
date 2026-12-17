# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:12:57.145Z",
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
    "out": "comparison/w2s/measured/pairs/r1",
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
| Typing (median of 5) | 21 ms | 45 ms | 41 ms |
| Main-thread CPU | 23% | 22% | 22% |
| CPU, all threads | 109% | 106% | 109% |
| Memory, first reading | 371 MB | 247 MB | 280 MB |
| Memory, first reading, after GC | 311 MB | 202 MB | 228 MB |
| First data | 650 ms | 360 ms | 415 ms |
| All widgets with data | 820 ms | 4453 ms | 4453 ms |
| Recovery after a 3 s block of the price chart | 3046 ms | 3089 ms | 3077 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 2 | 0 | 0 |
| Typing (median of 5) | 86 ms | 82 ms | 63 ms |
| First data | 1881 ms | 611 ms | 845 ms |
| All widgets with data | 5720 ms | 4549 ms | 4705 ms |
| Recovery after a 3 s block of the price chart | 3111 ms | 3784 ms | 3111 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

