# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:19:51.585Z",
  "args": {
    "extra": [
      "isoloop:own",
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2s/measured/pairs/r1",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:own",
    "isoloop:one",
    "mixed:teams"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 | 0 |
| Typing (median of 5) | 25 ms | 22 ms | 20 ms |
| Main-thread CPU | 21% | 22% | 22% |
| CPU, all threads | 114% | 100% | 109% |
| Memory, first reading | 372 MB | 248 MB | 279 MB |
| Memory, first reading, after GC | 313 MB | 199 MB | 231 MB |
| First data | 995 ms | 359 ms | 441 ms |
| All widgets with data | 4450 ms | 4443 ms | 4483 ms |
| Recovery after a 3 s block of the price chart | 3058 ms | 3067 ms | 3090 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 4 | 0 | 0 |
| Typing (median of 5) | 80 ms | 49 ms | 52 ms |
| First data | 1782 ms | 594 ms | 879 ms |
| All widgets with data | 5739 ms | 4562 ms | 4648 ms |
| Recovery after a 3 s block of the price chart | 3101 ms | 3859 ms | 3094 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

