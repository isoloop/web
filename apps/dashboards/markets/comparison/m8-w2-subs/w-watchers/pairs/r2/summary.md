# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:33:48.338Z",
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
    "out": "comparison/w2s/measured/pairs/r2",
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
| Typing (median of 5) | 40 ms | 41 ms | 20 ms |
| Main-thread CPU | 21% | 22% | 21% |
| CPU, all threads | 112% | 104% | 105% |
| Memory, first reading | 374 MB | 247 MB | 276 MB |
| Memory, first reading, after GC | 311 MB | 198 MB | 227 MB |
| First data | 1025 ms | 358 ms | 435 ms |
| All widgets with data | 4477 ms | 4348 ms | 4471 ms |
| Recovery after a 3 s block of the price chart | 3042 ms | 3074 ms | 3088 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 3 | 0 | 0 |
| Typing (median of 5) | 93 ms | 83 ms | 50 ms |
| First data | 1780 ms | 559 ms | 840 ms |
| All widgets with data | 5329 ms | 4598 ms | 4734 ms |
| Recovery after a 3 s block of the price chart | 3087 ms | 3978 ms | 3101 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 244 KB |

