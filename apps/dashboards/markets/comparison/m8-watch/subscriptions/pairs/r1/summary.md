# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:47:32.482Z",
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
| Typing (median of 5) | 25 ms | 22 ms |
| Main-thread CPU | 23% | 23% |
| CPU, all threads | 115% | 104% |
| Memory, first reading | 382 MB | 253 MB |
| Memory, first reading, after GC | 315 MB | 202 MB |
| First data | 674 ms | 361 ms |
| All widgets with data | 4656 ms | 4347 ms |
| Recovery after a 3 s block of the price chart | 3056 ms | 3165 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 5 | 1 |
| Typing (median of 5) | 87 ms | 80 ms |
| First data | 1420 ms | 575 ms |
| All widgets with data | 5529 ms | 4565 ms |
| Recovery after a 3 s block of the price chart | 3187 ms | 3078 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

