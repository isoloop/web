# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-16T23:07:37.616Z",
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
| Typing (median of 5) | 37 ms | 40 ms |
| Main-thread CPU | 12% | 19% |
| CPU, all threads | 90% | 103% |
| Memory, first reading | 244 MB | 278 MB |
| Memory, first reading, after GC | 196 MB | 226 MB |
| First data | 354 ms | 493 ms |
| All widgets with data | 4460 ms | 4367 ms |
| Recovery after a 3 s block of the price chart | 3087 ms | 3061 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

## firefox, Normal

### Measured alongside

| Figure | isoloop:one | mixed:teams |
| --- | --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 | 8 |
| Late frames (of ~60/s × window) | 0 | 0 |
| Typing (median of 5) | 45 ms | 46 ms |
| First data | 985 ms | 804 ms |
| All widgets with data | 4825 ms | 4633 ms |
| Recovery after a 3 s block of the price chart | 3821 ms | 3090 ms |
| JS loaded, gzipped | 194 KB | 236 KB |

