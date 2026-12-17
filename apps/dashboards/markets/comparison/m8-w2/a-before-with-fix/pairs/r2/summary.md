# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:27:03.091Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r2",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:one",
    "mixed:teams"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 43 ms | 26 ms |
| Main-thread CPU | 23% | 22% |
| CPU, all threads | 103% | 109% |
| Memory, first reading | 250 MB | 283 MB |
| Memory, first reading, after GC | 201 MB | 231 MB |
| First data | 399 ms | 508 ms |
| All widgets with data | 4498 ms | 4463 ms |
| Recovery after a 3 s block of the price chart | 3091 ms | 3068 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 78 ms | 58 ms |
| First data | 938 ms | 717 ms |
| All widgets with data | 4945 ms | 4676 ms |
| Recovery after a 3 s block of the price chart | 4018 ms | 3113 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

