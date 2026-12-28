# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:31:55.731Z",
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
| Typing (median of 5) | 25 ms | 38 ms |
| Main-thread CPU | 22% | 22% |
| CPU, all threads | 101% | 107% |
| Memory, first reading | 252 MB | 277 MB |
| Memory, first reading, after GC | 204 MB | 231 MB |
| First data | 378 ms | 411 ms |
| All widgets with data | 4478 ms | 4461 ms |
| Recovery after a 3 s block of the price chart | 3079 ms | 3070 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 1 |
| Typing (median of 5) | 70 ms | 50 ms |
| First data | 1106 ms | 776 ms |
| All widgets with data | 4941 ms | 4653 ms |
| Recovery after a 3 s block of the price chart | 3100 ms | 3098 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

