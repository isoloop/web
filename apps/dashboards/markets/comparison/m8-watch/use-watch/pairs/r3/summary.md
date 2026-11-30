# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-30T07:58:55.483Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/m8/pairs/r3",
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
| Typing (median of 5) | 42 ms | 37 ms |
| Main-thread CPU | 21% | 16% |
| CPU, all threads | 113% | 95% |
| Memory, first reading | 392 MB | 252 MB |
| Memory, first reading, after GC | 316 MB | 205 MB |
| First data | 611 ms | 335 ms |
| All widgets with data | 4386 ms | 4439 ms |
| Recovery after a 3 s block of the price chart | 3074 ms | 3151 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 |
| Late frames (of ~60/s × window) | 1 | 0 |
| Typing (median of 5) | 68 ms | 78 ms |
| First data | 1732 ms | 620 ms |
| All widgets with data | 5693 ms | 4656 ms |
| Recovery after a 3 s block of the price chart | 3182 ms | 3120 ms |
| JS loaded, gzipped | 192 KB | 192 KB |

