# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:02:46.969Z",
  "args": {
    "extra": [
      "isoloop:one",
      "mixed:teams"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox",
    "out": "comparison/w2/measured/pairs/r1",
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
| Typing (median of 5) | 43 ms | 20 ms |
| Main-thread CPU | 21% | 21% |
| CPU, all threads | 103% | 105% |
| Memory, first reading | 251 MB | 281 MB |
| Memory, first reading, after GC | 200 MB | 233 MB |
| First data | 370 ms | 442 ms |
| All widgets with data | 4480 ms | 4493 ms |
| Recovery after a 3 s block of the price chart | 3070 ms | 3077 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 53 ms | 60 ms |
| First data | 1002 ms | 849 ms |
| All widgets with data | 4860 ms | 4698 ms |
| Recovery after a 3 s block of the price chart | 3111 ms | 3089 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

