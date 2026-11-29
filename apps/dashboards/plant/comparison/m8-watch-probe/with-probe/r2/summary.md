# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T09:54:50.030Z",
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
| Typing (median of 5) | 29 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 99% |
| Memory, first reading | 304 MB |
| Memory, first reading, after GC | 243 MB |
| First data | 556 ms |
| All 72 widgets with data | 1777 ms |
| Recovery after a 3 s block | 3612 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.8 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 47 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 117% |
| Memory, first reading | 347 MB |
| Memory, first reading, after GC | 276 MB |
| First data | 539 ms |
| All 72 widgets with data | 1551 ms |
| Recovery after a 3 s block | 2839 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 118 ms |
| First data | 1450 ms |
| All 72 widgets with data | 2579 ms |
| Recovery after a 3 s block | 4199 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.6 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 1 |
| Typing (median of 5) | 91 ms |
| First data | 1211 ms |
| All 72 widgets with data | 2104 ms |
| Recovery after a 3 s block | 4387 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 153 |
| Typing (median of 5) | 131 ms |
| First data | 1798 ms |
| All 72 widgets with data | 2789 ms |
| Recovery after a 3 s block | 3976 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 166 |
| Typing (median of 5) | 128 ms |
| First data | 1011 ms |
| All 72 widgets with data | 2905 ms |
| Recovery after a 3 s block | 3563 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.3 KB |

