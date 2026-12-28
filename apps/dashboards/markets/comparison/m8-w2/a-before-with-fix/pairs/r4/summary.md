# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:46:26.328Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r4",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:one",
    "mixed:teams"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 36 ms | 41 ms |
| Main-thread CPU | 23% | 22% |
| CPU, all threads | 102% | 106% |
| Memory, first reading | 248 MB | 281 MB |
| Memory, first reading, after GC | 201 MB | 231 MB |
| First data | 378 ms | 460 ms |
| All widgets with data | 4473 ms | 4360 ms |
| Recovery after a 3 s block of the price chart | 3073 ms | 3105 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 79 ms | 44 ms |
| First data | 1074 ms | 797 ms |
| All widgets with data | 4861 ms | 4737 ms |
| Recovery after a 3 s block of the price chart | 3099 ms | 3093 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

