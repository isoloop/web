# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T09:45:12.130Z",
  "args": {
    "extra": [
      "isoloop:matched"
    ],
    "rates": "1,5",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox,webkit",
    "out": "comparison/m8/r1",
    "pair": [],
    "warm": "6",
    "window": "10",
    "summary-only": false
  },
  "configs": [
    "isoloop:matched"
  ],
  "cpus": "2,4,6,8"
}
```

Each pair ran interleaved (A, B, A, B…), one page at a time. **Gap** is B minus A within each round; the table gives its median over the rounds, as a share of A’s median, and its spread (lowest to highest round). Medians of A and B are over the rounds too. Stopped runs are left out and counted.

## chromium, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 53 ms |
| Main-thread CPU | 24% |
| CPU, all threads | 92% |
| Memory, first reading | 294 MB |
| Memory, first reading, after GC | 239 MB |
| First data | 675 ms |
| All 72 widgets with data | 2500 ms |
| Recovery after a 3 s block | 2871 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.8 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 42 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 111% |
| Memory, first reading | 345 MB |
| Memory, first reading, after GC | 274 MB |
| First data | 655 ms |
| All 72 widgets with data | 1538 ms |
| Recovery after a 3 s block | 2861 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.6 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 1 |
| Typing (median of 5) | 83 ms |
| First data | 1247 ms |
| All 72 widgets with data | 2357 ms |
| Recovery after a 3 s block | 3682 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.6 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 2 |
| Typing (median of 5) | 95 ms |
| First data | 954 ms |
| All 72 widgets with data | 1998 ms |
| Recovery after a 3 s block | 4502 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 142 |
| Typing (median of 5) | 136 ms |
| First data | 1764 ms |
| All 72 widgets with data | 2823 ms |
| Recovery after a 3 s block | 3656 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 173 |
| Typing (median of 5) | 239 ms |
| First data | 1243 ms |
| All 72 widgets with data | 1950 ms |
| Recovery after a 3 s block | 3851 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

