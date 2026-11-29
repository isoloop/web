# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T10:07:39.932Z",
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
| Typing (median of 5) | 24 ms |
| Main-thread CPU | 24% |
| CPU, all threads | 97% |
| Memory, first reading | 299 MB |
| Memory, first reading, after GC | 241 MB |
| First data | 675 ms |
| All 72 widgets with data | 1650 ms |
| Recovery after a 3 s block | 2956 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.6 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 20 ms |
| Main-thread CPU | 24% |
| CPU, all threads | 116% |
| Memory, first reading | 349 MB |
| Memory, first reading, after GC | 277 MB |
| First data | 646 ms |
| All 72 widgets with data | 1519 ms |
| Recovery after a 3 s block | 2946 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.8 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 1 |
| Typing (median of 5) | 72 ms |
| First data | 1210 ms |
| All 72 widgets with data | 2422 ms |
| Recovery after a 3 s block | 4308 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.5 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 117 ms |
| First data | 1016 ms |
| All 72 widgets with data | 1987 ms |
| Recovery after a 3 s block | 4491 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 161 |
| Typing (median of 5) | 232 ms |
| First data | 1831 ms |
| All 72 widgets with data | 2769 ms |
| Recovery after a 3 s block | 3431 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 179 |
| Typing (median of 5) | 241 ms |
| First data | 927 ms |
| All 72 widgets with data | 2367 ms |
| Recovery after a 3 s block | 3593 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.3 KB |

