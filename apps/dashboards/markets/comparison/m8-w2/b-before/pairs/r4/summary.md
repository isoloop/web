# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:51:16.886Z",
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
| Typing (median of 5) | 25 ms | 37 ms |
| Main-thread CPU | 13% | 13% |
| CPU, all threads | 88% | 93% |
| Memory, first reading | 244 MB | 278 MB |
| Memory, first reading, after GC | 199 MB | 227 MB |
| First data | 399 ms | 473 ms |
| All widgets with data | 4458 ms | 4381 ms |
| Recovery after a 3 s block of the price chart | 3085 ms | 3062 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 73 ms | 43 ms |
| First data | 1080 ms | 832 ms |
| All widgets with data | 4905 ms | 4636 ms |
| Recovery after a 3 s block of the price chart | 3076 ms | 3101 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

