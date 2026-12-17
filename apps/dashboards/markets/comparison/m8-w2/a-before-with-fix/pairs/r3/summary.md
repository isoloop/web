# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:36:46.261Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r3",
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
| Typing (median of 5) | 25 ms | 42 ms |
| Main-thread CPU | 22% | 23% |
| CPU, all threads | 103% | 109% |
| Memory, first reading | 241 MB | 280 MB |
| Memory, first reading, after GC | 200 MB | 228 MB |
| First data | 374 ms | 440 ms |
| All widgets with data | 4387 ms | 4387 ms |
| Recovery after a 3 s block of the price chart | 3074 ms | 3083 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 79 ms | 47 ms |
| First data | 993 ms | 875 ms |
| All widgets with data | 4836 ms | 4734 ms |
| Recovery after a 3 s block of the price chart | 3075 ms | 3098 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

