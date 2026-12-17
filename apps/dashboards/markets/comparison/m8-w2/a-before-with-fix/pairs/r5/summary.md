# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T00:10:40.492Z",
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
| Typing (median of 5) | 23 ms | 42 ms |
| Main-thread CPU | 22% | 22% |
| CPU, all threads | 106% | 106% |
| Memory, first reading | 248 MB | 280 MB |
| Memory, first reading, after GC | 200 MB | 231 MB |
| First data | 400 ms | 435 ms |
| All widgets with data | 4467 ms | 4380 ms |
| Recovery after a 3 s block of the price chart | 3076 ms | 3071 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 77 ms | 52 ms |
| First data | 936 ms | 836 ms |
| All widgets with data | 4984 ms | 4643 ms |
| Recovery after a 3 s block of the price chart | 3085 ms | 3093 ms |
| JS loaded, gzipped | 195 KB | 236 KB |

