# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T10:10:52.862Z",
  "args": {
    "extra": [
      "isoloop:matched"
    ],
    "rates": "1,5",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox,webkit",
    "out": "comparison/m8/r5",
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
| Typing (median of 5) | 26 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 100% |
| Memory, first reading | 298 MB |
| Memory, first reading, after GC | 244 MB |
| First data | 554 ms |
| All 72 widgets with data | 2487 ms |
| Recovery after a 3 s block | 2867 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 46 ms |
| Main-thread CPU | 26% |
| CPU, all threads | 114% |
| Memory, first reading | 342 MB |
| Memory, first reading, after GC | 274 MB |
| First data | 574 ms |
| All 72 widgets with data | 1537 ms |
| Recovery after a 3 s block | 2971 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.7 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 78 ms |
| First data | 1559 ms |
| All 72 widgets with data | 2438 ms |
| Recovery after a 3 s block | 3606 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.5 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 2 |
| Typing (median of 5) | 93 ms |
| First data | 1087 ms |
| All 72 widgets with data | 2851 ms |
| Recovery after a 3 s block | 3755 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 146 |
| Typing (median of 5) | 113 ms |
| First data | 1807 ms |
| All 72 widgets with data | 2896 ms |
| Recovery after a 3 s block | 3914 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 158 |
| Typing (median of 5) | 251 ms |
| First data | 996 ms |
| All 72 widgets with data | 2942 ms |
| Recovery after a 3 s block | 4233 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.3 KB |

