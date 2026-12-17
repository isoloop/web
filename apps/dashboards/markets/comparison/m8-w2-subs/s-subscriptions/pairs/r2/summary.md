# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T01:26:49.537Z",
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
| Typing (median of 5) | 23 ms | 21 ms | 41 ms |
| Main-thread CPU | 21% | 22% | 22% |
| CPU, all threads | 113% | 101% | 108% |
| Memory, first reading | 373 MB | 247 MB | 280 MB |
| Memory, first reading, after GC | 312 MB | 202 MB | 230 MB |
| First data | 955 ms | 358 ms | 459 ms |
| All widgets with data | 4457 ms | 4426 ms | 4491 ms |
| Recovery after a 3 s block of the price chart | 3043 ms | 3087 ms | 3083 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:own | isoloop:one | mixed:teams |
| --- | --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 22 | 1 | 8 |
| Late frames (of ~60/s × window) | 6 | 0 | 0 |
| Typing (median of 5) | 77 ms | 77 ms | 54 ms |
| First data | 1604 ms | 676 ms | 837 ms |
| All widgets with data | 5757 ms | 4633 ms | 4702 ms |
| Recovery after a 3 s block of the price chart | 3196 ms | 3921 ms | 3116 ms |
| JS loaded, gzipped | 203 KB | 203 KB | 243 KB |

