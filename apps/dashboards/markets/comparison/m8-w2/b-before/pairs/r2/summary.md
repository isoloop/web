# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:17:19.772Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r2",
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
| Typing (median of 5) | 36 ms | 40 ms |
| Main-thread CPU | 12% | 13% |
| CPU, all threads | 90% | 94% |
| Memory, first reading | 245 MB | 276 MB |
| Memory, first reading, after GC | 197 MB | 224 MB |
| First data | 397 ms | 460 ms |
| All widgets with data | 4484 ms | 4463 ms |
| Recovery after a 3 s block of the price chart | 3045 ms | 3074 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 81 ms | 70 ms |
| First data | 884 ms | 700 ms |
| All widgets with data | 4819 ms | 4713 ms |
| Recovery after a 3 s block of the price chart | 3069 ms | 3084 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

