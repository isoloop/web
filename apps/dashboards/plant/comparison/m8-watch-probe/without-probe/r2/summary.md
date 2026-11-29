# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T09:51:37.204Z",
  "args": {
    "extra": [
      "isoloop:matched"
    ],
    "rates": "1,5",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox,webkit",
    "out": "comparison/m8/r2",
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
| Typing (median of 5) | 48 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 91% |
| Memory, first reading | 311 MB |
| Memory, first reading, after GC | 243 MB |
| First data | 601 ms |
| All 72 widgets with data | 1794 ms |
| Recovery after a 3 s block | 3538 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 44 ms |
| Main-thread CPU | 26% |
| CPU, all threads | 112% |
| Memory, first reading | 342 MB |
| Memory, first reading, after GC | 277 MB |
| First data | 575 ms |
| All 72 widgets with data | 1561 ms |
| Recovery after a 3 s block | 2871 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.8 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 103 ms |
| First data | 1459 ms |
| All 72 widgets with data | 2527 ms |
| Recovery after a 3 s block | 4374 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.5 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 2 |
| Typing (median of 5) | 100 ms |
| First data | 1070 ms |
| All 72 widgets with data | 1908 ms |
| Recovery after a 3 s block | 3657 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 145 |
| Typing (median of 5) | 132 ms |
| First data | 1759 ms |
| All 72 widgets with data | 2933 ms |
| Recovery after a 3 s block | 3565 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 168 |
| Typing (median of 5) | 149 ms |
| First data | 964 ms |
| All 72 widgets with data | 3067 ms |
| Recovery after a 3 s block | 3511 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

