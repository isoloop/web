# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T00:00:59.152Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r5",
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
| Typing (median of 5) | 25 ms | 40 ms |
| Main-thread CPU | 12% | 12% |
| CPU, all threads | 90% | 90% |
| Memory, first reading | 244 MB | 278 MB |
| Memory, first reading, after GC | 196 MB | 228 MB |
| First data | 379 ms | 472 ms |
| All widgets with data | 4492 ms | 4380 ms |
| Recovery after a 3 s block of the price chart | 3085 ms | 3073 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 53 ms | 54 ms |
| First data | 1069 ms | 857 ms |
| All widgets with data | 4942 ms | 4670 ms |
| Recovery after a 3 s block of the price chart | 3103 ms | 3104 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

