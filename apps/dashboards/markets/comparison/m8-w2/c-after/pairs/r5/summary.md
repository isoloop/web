# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T00:05:49.886Z",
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
| Typing (median of 5) | 27 ms | 41 ms |
| Main-thread CPU | 23% | 21% |
| CPU, all threads | 104% | 107% |
| Memory, first reading | 251 MB | 282 MB |
| Memory, first reading, after GC | 202 MB | 230 MB |
| First data | 498 ms | 422 ms |
| All widgets with data | 4374 ms | 4374 ms |
| Recovery after a 3 s block of the price chart | 3076 ms | 3075 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 72 ms | 49 ms |
| First data | 1066 ms | 791 ms |
| All widgets with data | 4854 ms | 4616 ms |
| Recovery after a 3 s block of the price chart | 3099 ms | 3083 ms |
| JS loaded, gzipped | 200 KB | 241 KB |

