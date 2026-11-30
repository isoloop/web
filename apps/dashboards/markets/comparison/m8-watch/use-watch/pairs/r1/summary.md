# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:49:49.756Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r1",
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
| Typing (median of 5) | 20 ms | 44 ms |
| Main-thread CPU | 24% | 19% |
| CPU, all threads | 118% | 99% |
| Memory, first reading | 391 MB | 252 MB |
| Memory, first reading, after GC | 317 MB | 204 MB |
| First data | 965 ms | 431 ms |
| All widgets with data | 4490 ms | 4438 ms |
| Recovery after a 3 s block of the price chart | 3060 ms | 3145 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 9 | 1 |
| Typing (median of 5) | 79 ms | 72 ms |
| First data | 1678 ms | 637 ms |
| All widgets with data | 5554 ms | 4624 ms |
| Recovery after a 3 s block of the price chart | 3085 ms | 3097 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

