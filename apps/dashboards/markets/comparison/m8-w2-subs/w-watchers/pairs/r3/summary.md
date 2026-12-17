# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:40:45.548Z",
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
    "out": "comparison/w2s/measured/pairs/r3",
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
| Typing (median of 5) | 42 ms | 42 ms | 37 ms |
| Main-thread CPU | 23% | 22% | 22% |
| CPU, all threads | 113% | 103% | 108% |
| Memory, first reading | 376 MB | 243 MB | 284 MB |
| Memory, first reading, after GC | 312 MB | 202 MB | 231 MB |
| First data | 761 ms | 457 ms | 435 ms |
| All widgets with data | 4466 ms | 4343 ms | 4379 ms |
| Recovery after a 3 s block of the price chart | 3042 ms | 3076 ms | 3068 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 3 | 0 | 0 |
| Typing (median of 5) | 69 ms | 71 ms | 52 ms |
| First data | 1812 ms | 697 ms | 867 ms |
| All widgets with data | 5406 ms | 4654 ms | 4679 ms |
| Recovery after a 3 s block of the price chart | 3097 ms | 3829 ms | 3100 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

