# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T08:08:00.758Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r5",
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
| Typing (median of 5) | 39 ms | 27 ms |
| Main-thread CPU | 14% | 23% |
| CPU, all threads | 103% | 108% |
| Memory, first reading | 378 MB | 240 MB |
| Memory, first reading, after GC | 316 MB | 209 MB |
| First data | 978 ms | 431 ms |
| All widgets with data | 4519 ms | 4316 ms |
| Recovery after a 3 s block of the price chart | 3062 ms | 3149 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 6 | 0 |
| Typing (median of 5) | 82 ms | 75 ms |
| First data | 1776 ms | 596 ms |
| All widgets with data | 5780 ms | 4558 ms |
| Recovery after a 3 s block of the price chart | 3157 ms | 3101 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

