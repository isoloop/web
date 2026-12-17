# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:22:11.403Z",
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
| Typing (median of 5) | 36 ms | 39 ms |
| Main-thread CPU | 23% | 22% |
| CPU, all threads | 107% | 106% |
| Memory, first reading | 248 MB | 279 MB |
| Memory, first reading, after GC | 198 MB | 232 MB |
| First data | 398 ms | 422 ms |
| All widgets with data | 4388 ms | 4388 ms |
| Recovery after a 3 s block of the price chart | 3094 ms | 3076 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 56 ms | 54 ms |
| First data | 1062 ms | 853 ms |
| All widgets with data | 4934 ms | 4657 ms |
| Recovery after a 3 s block of the price chart | 4014 ms | 3102 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

