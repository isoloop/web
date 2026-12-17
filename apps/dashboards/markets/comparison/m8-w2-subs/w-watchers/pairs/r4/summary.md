# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T02:01:41.350Z",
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
| Typing (median of 5) | 19 ms | 19 ms | 37 ms |
| Main-thread CPU | 23% | 22% | 22% |
| CPU, all threads | 114% | 103% | 106% |
| Memory, first reading | 374 MB | 248 MB | 280 MB |
| Memory, first reading, after GC | 312 MB | 199 MB | 231 MB |
| First data | 1020 ms | 390 ms | 457 ms |
| All widgets with data | 4412 ms | 4447 ms | 4476 ms |
| Recovery after a 3 s block of the price chart | 3046 ms | 3078 ms | 3068 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 3 | 0 | 0 |
| Typing (median of 5) | 62 ms | 79 ms | 55 ms |
| First data | 1711 ms | 706 ms | 744 ms |
| All widgets with data | 5378 ms | 4633 ms | 4670 ms |
| Recovery after a 3 s block of the price chart | 3086 ms | 3078 ms | 3103 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

