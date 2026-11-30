# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:52:06.107Z",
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
| Typing (median of 5) | 19 ms | 37 ms |
| Main-thread CPU | 21% | 23% |
| CPU, all threads | 114% | 105% |
| Memory, first reading | 380 MB | 245 MB |
| Memory, first reading, after GC | 319 MB | 203 MB |
| First data | 945 ms | 378 ms |
| All widgets with data | 4448 ms | 4432 ms |
| Recovery after a 3 s block of the price chart | 3057 ms | 3146 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 7 | 0 |
| Typing (median of 5) | 67 ms | 77 ms |
| First data | 1703 ms | 649 ms |
| All widgets with data | 5701 ms | 4540 ms |
| Recovery after a 3 s block of the price chart | 3096 ms | 3085 ms |
| JS loaded, gzipped | 191 KB | 191 KB |

