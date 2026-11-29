# Plant dashboard, head-to-head

Run settings:

```json
{
  "started": "2026-11-29T09:58:03.881Z",
  "args": {
    "extra": [
      "isoloop:matched"
    ],
    "rates": "1,5",
    "rounds": "1",
    "hold": "0",
    "engines": "chromium,firefox,webkit",
    "out": "comparison/m8/r3",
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
| Typing (median of 5) | 46 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 93% |
| Memory, first reading | 297 MB |
| Memory, first reading, after GC | 249 MB |
| First data | 723 ms |
| All 72 widgets with data | 2500 ms |
| Recovery after a 3 s block | 2899 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.8 KB |

## chromium, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 21 ms |
| Main-thread CPU | 25% |
| CPU, all threads | 112% |
| Memory, first reading | 346 MB |
| Memory, first reading, after GC | 276 MB |
| First data | 606 ms |
| All 72 widgets with data | 1532 ms |
| Recovery after a 3 s block | 2974 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 17.5 KB |

## firefox, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 0 |
| Typing (median of 5) | 111 ms |
| First data | 1426 ms |
| All 72 widgets with data | 2942 ms |
| Recovery after a 3 s block | 3951 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.5 KB |

## firefox, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 3 |
| Typing (median of 5) | 82 ms |
| First data | 1063 ms |
| All 72 widgets with data | 1936 ms |
| Recovery after a 3 s block | 3621 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.4 KB |

## webkit, 1 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 154 |
| Typing (median of 5) | 121 ms |
| First data | 1789 ms |
| All 72 widgets with data | 2864 ms |
| Recovery after a 3 s block | 3718 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 18.1 KB |

## webkit, 5 kHz

### Measured alongside

| Figure | isoloop:matched |
| --- | --- |
| Workers (Isoloop also runs the bus worker, not counted) | 10 |
| Late frames (of ~60/s × window) | 151 |
| Typing (median of 5) | 227 ms |
| First data | 893 ms |
| All 72 widgets with data | 2133 ms |
| Recovery after a 3 s block | 3548 ms |
| Data gap, T3 | 0.0 s |
| Data gap, other machines | 0.0 s |
| Ring buffer, as JSON (Isoloop only) | 15.3 KB |

