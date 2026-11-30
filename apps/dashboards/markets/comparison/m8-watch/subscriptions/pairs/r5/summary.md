# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T08:05:44.465Z",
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
| Typing (median of 5) | 25 ms | 23 ms |
| Main-thread CPU | 23% | 22% |
| CPU, all threads | 114% | 105% |
| Memory, first reading | 381 MB | 256 MB |
| Memory, first reading, after GC | 317 MB | 204 MB |
| First data | 922 ms | 355 ms |
| All widgets with data | 4682 ms | 4336 ms |
| Recovery after a 3 s block of the price chart | 3058 ms | 3173 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 4 | 0 |
| Typing (median of 5) | 90 ms | 73 ms |
| First data | 1760 ms | 587 ms |
| All widgets with data | 5661 ms | 4575 ms |
| Recovery after a 3 s block of the price chart | 3181 ms | 3798 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

