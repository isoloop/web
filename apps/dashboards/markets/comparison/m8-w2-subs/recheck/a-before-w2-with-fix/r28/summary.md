# Markets dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-12-17T03:01:01.089Z",
  "args": {
    "extra": [
      "isoloop:one"
    ],
    "sizes": "normal",
    "rounds": "1",
    "hold": "0",
    "engines": "firefox",
    "out": "comparison/recheck/measured/r28",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:one"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## firefox, Normal

### Measured alongside

| Figure | isoloop:one |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 1 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 73 ms |
| First data | 1039 ms |
| All widgets with data | 4948 ms |
| Recovery after a 3 s block of the price chart | 3102 ms |
| JS loaded, gzipped | 195 KB |

