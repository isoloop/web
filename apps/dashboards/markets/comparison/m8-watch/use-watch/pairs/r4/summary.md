# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T08:03:28.732Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r4",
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
| Typing (median of 5) | 42 ms | 15 ms |
| Main-thread CPU | 19% | 13% |
| CPU, all threads | 107% | 92% |
| Memory, first reading | 380 MB | 258 MB |
| Memory, first reading, after GC | 316 MB | 203 MB |
| First data | 956 ms | 458 ms |
| All widgets with data | 4454 ms | 4421 ms |
| Recovery after a 3 s block of the price chart | 3061 ms | 3168 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 3 | 0 |
| Typing (median of 5) | 74 ms | 75 ms |
| First data | 1764 ms | 619 ms |
| All widgets with data | 5215 ms | 4539 ms |
| Recovery after a 3 s block of the price chart | 3101 ms | 3083 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

