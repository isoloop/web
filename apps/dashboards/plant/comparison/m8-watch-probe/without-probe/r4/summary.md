# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T10:04:28.469Z",
  "args": {
    "extra": [
      "isoloop:matched"
    ],
    "rates": "1,5",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox,webkit",
    "out": "comparison/m8/r4",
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
| Typing (median of 5) | 23 ms |
| Main-thread CPU | 26% |
| CPU, all threads | 106% |
| Memory, first reading | 304 MB |
| Memory, first reading, after GC | 245 MB |
| First data | 749 ms |
| All 72 widgets with data | 1647 ms |
| Recovery after a 3 s block | 2879 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 24 ms |
| Main-thread CPU | 26% |
| CPU, all threads | 117% |
| Memory, first reading | 347 MB |
| Memory, first reading, after GC | 273 MB |
| First data | 614 ms |
| All 72 widgets with data | 1517 ms |
| Recovery after a 3 s block | 2897 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 1 |
| Typing (median of 5) | 70 ms |
| First data | 1341 ms |
| All 72 widgets with data | 2498 ms |
| Recovery after a 3 s block | 4482 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.5 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 77 ms |
| First data | 1184 ms |
| All 72 widgets with data | 1939 ms |
| Recovery after a 3 s block | 3669 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 150 |
| Typing (median of 5) | 118 ms |
| First data | 1769 ms |
| All 72 widgets with data | 2821 ms |
| Recovery after a 3 s block | 3765 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 164 |
| Typing (median of 5) | 236 ms |
| First data | 838 ms |
| All 72 widgets with data | 2868 ms |
| Recovery after a 3 s block | 3538 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.3 KB |

