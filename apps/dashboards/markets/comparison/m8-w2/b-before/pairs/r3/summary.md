# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:41:35.855Z",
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
| Typing (median of 5) | 40 ms | 39 ms |
| Main-thread CPU | 12% | 12% |
| CPU, all threads | 89% | 90% |
| Memory, first reading | 233 MB | 275 MB |
| Memory, first reading, after GC | 195 MB | 223 MB |
| First data | 373 ms | 456 ms |
| All widgets with data | 4348 ms | 4478 ms |
| Recovery after a 3 s block of the price chart | 3075 ms | 3074 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 82 ms | 46 ms |
| First data | 1004 ms | 831 ms |
| All widgets with data | 4896 ms | 4674 ms |
| Recovery after a 3 s block of the price chart | 3980 ms | 3103 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

