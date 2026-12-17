# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:47:44.288Z",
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
    "out": "comparison/w2s/measured/pairs/r3",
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
| Typing (median of 5) | 24 ms | 41 ms | 40 ms |
| Main-thread CPU | 22% | 22% | 22% |
| CPU, all threads | 111% | 104% | 107% |
| Memory, first reading | 378 MB | 248 MB | 280 MB |
| Memory, first reading, after GC | 311 MB | 199 MB | 231 MB |
| First data | 913 ms | 358 ms | 435 ms |
| All widgets with data | 4415 ms | 4434 ms | 4488 ms |
| Recovery after a 3 s block of the price chart | 3047 ms | 3079 ms | 3089 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 4 | 1 | 0 |
| Typing (median of 5) | 69 ms | 45 ms | 53 ms |
| First data | 1823 ms | 690 ms | 813 ms |
| All widgets with data | 5686 ms | 4613 ms | 4656 ms |
| Recovery after a 3 s block of the price chart | 3183 ms | 3835 ms | 3099 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

