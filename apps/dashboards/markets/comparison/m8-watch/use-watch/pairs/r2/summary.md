# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:54:22.392Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r2",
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
| Typing (median of 5) | 41 ms | 37 ms |
| Main-thread CPU | 14% | 13% |
| CPU, all threads | 102% | 91% |
| Memory, first reading | 386 MB | 252 MB |
| Memory, first reading, after GC | 315 MB | 199 MB |
| First data | 739 ms | 455 ms |
| All widgets with data | 4411 ms | 4409 ms |
| Recovery after a 3 s block of the price chart | 3061 ms | 3189 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 3 | 1 |
| Typing (median of 5) | 66 ms | 66 ms |
| First data | 1491 ms | 658 ms |
| All widgets with data | 5324 ms | 4591 ms |
| Recovery after a 3 s block of the price chart | 3121 ms | 3110 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

