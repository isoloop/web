# js-bench: base

## Findings

**0.2.0-next.1 against 0.1.0.** 417 runs over 3 rounds, every copy reported, run straight through with no stop. Same machine (bench machine 1, 4 cores at 2.0 GHz), same `base` profile, same `calibration.json`, Chromium. js-bench at `8f361fe`: the 0.1.0 code with `@isoloop/*` set to 0.2.0-next.1 and `isoloop migrate 0.2` applied (`publish(topic, value, { key })`); `run.json` didn't record the commit. All figures are operations per second, the median of 3 rounds. The full comparison is in [`compare-0.1.0.md`](compare-0.1.0.md).

1. **Isoloop's throughput held.** 70 of 71 Isoloop figures are within the noise of 0.1.0 (3 %, or the spread between rounds when that's larger). The native figures held too (68 compared), so the machine and the browser behaved the same on both runs.
   - Sorting 10k numbers, 4 copies, a worker each: 910 then 912.
   - Small filter/map, 4 copies, a worker each: 2,553,358 then 2,539,164.

2. **One figure changed, and it's faster: the balancer sorting 10k numbers with 4 copies** went from 858 to 904 (+5 %), which is 99 % of plain Workers' 914, up from 94 %.

3. **`structuredClone` of a 5 MB object is still slower in Isoloop's worker,** by the same amount as in 0.1.0: one copy 6.3 against 7.2 on a plain Worker (88 %); four copies on the balancer 20.5 against 25.1. The cause is still unmeasured.

4. **Sharing a worker still changes two workloads,** as in 0.1.0: filter/map/reduce on 10k objects is faster when four copies share one worker (4,635 against the main thread's 2,805), and dedupe + group 10k is slower (1,028 against 1,232).

5. **The mixed scenario (2 heavy copies and 6 cheap ones):** a worker each 1,890,315, the balancer 1,618,405, one shared worker 333,948. The balancer's total is 7 % under 0.1.0's 1,734,621, inside its ±13 % spread between rounds, so it doesn't count as a change.

bench-machine-1 (AMD Ryzen 7 5825U with Radeon Graphics), 400–1997 MHz seen, cpuset `2,4,6,8`, cpu.max `max 100000`, balancer maxWorkers 4. `@isoloop/host` 0.2.0-next.1, js-bench `null`, 2026-12-01T19:03Z. 3 round(s); figures are medians over rounds, with the min–max.

## chromium 158.0.8127.18

### cheap

Operations per second, all copies together (median, min–max). × columns: against native-main and native-worker at the same n. Lateness: the main thread's 100 ms timer, p95.

| workload | n | placement | ops/s | min–max | × main | × worker | op p50 µs | lateness p95 ms | moves |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| array-push-pop-indexof | 1 | native-main | 1,259,759 | 1,258,922–1,260,787 | 1.00× | 1.00× | 0.8 | 10.4 |  |
| array-push-pop-indexof | 1 | native-worker | 1,256,314 | 1,253,478–1,260,178 | 1.00× | 1.00× | 0.8 | 0.2 |  |
| array-push-pop-indexof | 1 | isoloop-own | 1,262,253 | 1,257,456–1,268,838 | 1.00× | 1.00× | 0.8 | 0.2 |  |
| array-push-pop-indexof | 4 | native-main | 1,633,764 | 1,628,245–1,637,038 | 1.00× | 0.32× | 0.6 | 203 |  |
| array-push-pop-indexof | 4 | native-worker | 5,040,065 | 4,830,222–5,118,082 | 3.08× | 1.00× | 0.8 | 2.8 |  |
| array-push-pop-indexof | 4 | isoloop-own | 5,060,754 | 4,981,176–5,070,290 | 3.10× | 1.00× | 0.8 | 2.7 |  |
| array-push-pop-indexof | 4 | isoloop-one | 1,606,870 | 1,606,280–1,610,810 | 0.98× | 0.32× | 0.6 | 0.1 |  |
| array-push-pop-indexof | 4 | isoloop-balancer | 4,877,349 | 4,855,213–5,220,215 | 2.99× | 0.97× | 0.8 | 2.0 | 4, 2, 2 |
| map-get-set | 1 | native-main | 601,658 | 600,765–603,986 | 1.00× | 1.00× | 1.5 | 10.1 |  |
| map-get-set | 1 | native-worker | 601,552 | 600,667–604,464 | 1.00× | 1.00× | 1.5 | 0.3 |  |
| map-get-set | 1 | isoloop-own | 600,915 | 594,658–601,349 | 1.00× | 1.00× | 1.5 | 0.2 |  |
| map-get-set | 4 | native-main | 619,819 | 616,491–621,651 | 1.00× | 0.26× | 1.7 | 203 |  |
| map-get-set | 4 | native-worker | 2,428,006 | 2,424,281–2,432,184 | 3.92× | 1.00× | 1.5 | 2.4 |  |
| map-get-set | 4 | isoloop-own | 2,429,458 | 2,422,422–2,430,989 | 3.92× | 1.00× | 1.5 | 2.0 |  |
| map-get-set | 4 | isoloop-one | 612,296 | 611,730–614,057 | 0.99× | 0.25× | 1.7 | 0.1 |  |
| map-get-set | 4 | isoloop-balancer | 2,305,053 | 2,272,954–2,329,409 | 3.72× | 0.95× | 1.5 | 1.8 | 2, 2, 4 |
| object-read-write | 1 | native-main | 462,706 | 456,083–462,890 | 1.00× | 1.00× | 2.0 | 9.7 |  |
| object-read-write | 1 | native-worker | 463,910 | 463,597–464,066 | 1.00× | 1.00× | 2.0 | 0.3 |  |
| object-read-write | 1 | isoloop-own | 463,692 | 460,489–463,910 | 1.00× | 1.00× | 2.0 | 0.2 |  |
| object-read-write | 4 | native-main | 486,826 | 485,785–490,328 | 1.00× | 0.27× | 2.0 | 203 |  |
| object-read-write | 4 | native-worker | 1,824,596 | 1,820,605–1,840,434 | 3.75× | 1.00× | 2.0 | 2.2 |  |
| object-read-write | 4 | isoloop-own | 1,810,643 | 1,796,723–1,817,123 | 3.72× | 0.99× | 2.0 | 2.5 |  |
| object-read-write | 4 | isoloop-one | 487,791 | 485,622–493,891 | 1.00× | 0.27× | 2.0 | 0.1 |  |
| object-read-write | 4 | isoloop-balancer | 1,811,343 | 1,802,517–1,817,960 | 3.72× | 0.99× | 2.0 | 2.0 | 2, 2, 2 |
| set-add-has-delete | 1 | native-main | 193,703 | 193,530–193,830 | 1.00× | 1.00× | 4.5 | 9.9 |  |
| set-add-has-delete | 1 | native-worker | 193,693 | 193,507–194,443 | 1.00× | 1.00× | 4.5 | 0.2 |  |
| set-add-has-delete | 1 | isoloop-own | 194,060 | 193,783–194,527 | 1.00× | 1.00× | 4.5 | 0.1 |  |
| set-add-has-delete | 4 | native-main | 204,307 | 203,937–204,813 | 1.00× | 0.26× | 4.5 | 204 |  |
| set-add-has-delete | 4 | native-worker | 775,880 | 763,733–777,133 | 3.80× | 1.00× | 5.0 | 2.3 |  |
| set-add-has-delete | 4 | isoloop-own | 774,347 | 763,160–775,483 | 3.79× | 1.00× | 4.8 | 2.4 |  |
| set-add-has-delete | 4 | isoloop-one | 205,257 | 204,877–205,340 | 1.00× | 0.26× | 4.5 | 0.2 |  |
| set-add-has-delete | 4 | isoloop-balancer | 763,443 | 762,260–764,790 | 3.74× | 0.98× | 5.0 | 2.1 | 2, 2, 2 |
| small-filter-map | 1 | native-main | 648,586 | 643,701–649,323 | 1.00× | 1.03× | 1.4 | 10.2 |  |
| small-filter-map | 1 | native-worker | 630,485 | 625,517–1,082,230 | 0.97× | 1.00× | 1.4 | 0.2 |  |
| small-filter-map | 1 | isoloop-own | 627,627 | 623,065–630,853 | 0.97× | 1.00× | 1.4 | 0.2 |  |
| small-filter-map | 4 | native-main | 707,739 | 699,997–711,637 | 1.00× | 0.28× | 1.4 | 202 |  |
| small-filter-map | 4 | native-worker | 2,517,781 | 2,513,772–2,540,335 | 3.56× | 1.00× | 1.4 | 2.1 |  |
| small-filter-map | 4 | isoloop-own | 2,539,164 | 2,533,616–2,546,547 | 3.59× | 1.01× | 1.4 | 2.6 |  |
| small-filter-map | 4 | isoloop-one | 687,821 | 686,817–689,259 | 0.97× | 0.27× | 1.4 | 0.1 |  |
| small-filter-map | 4 | isoloop-balancer | 2,531,533 | 2,517,533–2,545,017 | 3.58× | 1.01× | 1.4 | 1.9 | 2, 2, 2 |

### regular

Operations per second, all copies together (median, min–max). × columns: against native-main and native-worker at the same n. Lateness: the main thread's 100 ms timer, p95.

| workload | n | placement | ops/s | min–max | × main | × worker | op p50 µs | lateness p95 ms | moves |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| filter-map-reduce-10k | 1 | native-main | 2,596 | 2,596–2,603 | 1.00× | 1.00× | 367 | 10.5 |  |
| filter-map-reduce-10k | 1 | native-worker | 2,596 | 2,594–2,600 | 1.00× | 1.00× | 367 | 0.2 |  |
| filter-map-reduce-10k | 1 | isoloop-own | 2,596 | 2,590–2,600 | 1.00× | 1.00× | 367 | 0.1 |  |
| filter-map-reduce-10k | 4 | native-main | 2,805 | 2,804–2,815 | 1.00× | 0.27× | 367 | 204 |  |
| filter-map-reduce-10k | 4 | native-worker | 10,556 | 10,556–10,558 | 3.76× | 1.00× | 367 | 2.5 |  |
| filter-map-reduce-10k | 4 | isoloop-own | 10,528 | 10,510–10,535 | 3.75× | 1.00× | 367 | 2.5 |  |
| filter-map-reduce-10k | 4 | isoloop-one | 4,635 | 4,399–4,646 | 1.65× | 0.44× | 233 | 0.1 |  |
| filter-map-reduce-10k | 4 | isoloop-balancer | 15,417 | 15,080–15,514 | 5.50× | 1.46× | 267 | 2.1 | 9, 10, 12 |
| json-roundtrip-50kb | 1 | native-main | 3,229 | 3,223–3,230 | 1.00× | 1.02× | 300 | 10.1 |  |
| json-roundtrip-50kb | 1 | native-worker | 3,152 | 3,144–3,155 | 0.98× | 1.00× | 300 | 0.2 |  |
| json-roundtrip-50kb | 1 | isoloop-own | 3,107 | 2,920–3,129 | 0.96× | 0.99× | 300 | 0.2 |  |
| json-roundtrip-50kb | 4 | native-main | 3,468 | 3,464–3,488 | 1.00× | 0.27× | 300 | 203 |  |
| json-roundtrip-50kb | 4 | native-worker | 12,682 | 12,646–12,696 | 3.66× | 1.00× | 300 | 2.5 |  |
| json-roundtrip-50kb | 4 | isoloop-own | 12,557 | 12,544–12,566 | 3.62× | 0.99× | 300 | 2.1 |  |
| json-roundtrip-50kb | 4 | isoloop-one | 3,471 | 3,463–3,475 | 1.00× | 0.27× | 300 | 0.1 |  |
| json-roundtrip-50kb | 4 | isoloop-balancer | 12,484 | 12,442–12,572 | 3.60× | 0.98× | 300 | 2.3 | 2, 2, 2 |
| map-build-lookup-10k | 1 | native-main | 1,035 | 1,035–1,036 | 1.00× | 1.00× | 900 | 10.2 |  |
| map-build-lookup-10k | 1 | native-worker | 1,033 | 1,032–1,035 | 1.00× | 1.00× | 900 | 0.2 |  |
| map-build-lookup-10k | 1 | isoloop-own | 1,036 | 1,035–1,036 | 1.00× | 1.00× | 900 | 0.2 |  |
| map-build-lookup-10k | 4 | native-main | 1,118 | 1,116–1,119 | 1.00× | 0.28× | 900 | 203 |  |
| map-build-lookup-10k | 4 | native-worker | 4,065 | 4,059–4,069 | 3.63× | 1.00× | 900 | 2.8 |  |
| map-build-lookup-10k | 4 | isoloop-own | 4,048 | 4,040–4,058 | 3.62× | 1.00× | 900 | 2.2 |  |
| map-build-lookup-10k | 4 | isoloop-one | 1,114 | 1,113–1,115 | 1.00× | 0.27× | 900 | 0.1 |  |
| map-build-lookup-10k | 4 | isoloop-balancer | 4,009 | 3,912–4,012 | 3.58× | 0.99× | 900 | 2.5 | 0, 2, 4 |
| set-dedupe-groupby-10k | 1 | native-main | 1,136 | 1,135–1,137 | 1.00× | 1.00× | 800 | 10.0 |  |
| set-dedupe-groupby-10k | 1 | native-worker | 1,136 | 1,132–1,136 | 1.00× | 1.00× | 800 | 0.2 |  |
| set-dedupe-groupby-10k | 1 | isoloop-own | 1,135 | 1,135–1,135 | 1.00× | 1.00× | 800 | 0.1 |  |
| set-dedupe-groupby-10k | 4 | native-main | 1,232 | 1,231–1,235 | 1.00× | 0.27× | 800 | 203 |  |
| set-dedupe-groupby-10k | 4 | native-worker | 4,592 | 4,590–4,593 | 3.73× | 1.00× | 800 | 2.6 |  |
| set-dedupe-groupby-10k | 4 | isoloop-own | 4,569 | 4,568–4,577 | 3.71× | 1.00× | 800 | 2.4 |  |
| set-dedupe-groupby-10k | 4 | isoloop-one | 1,028 | 1,027–1,028 | 0.83× | 0.22× | 1,000 | 0.1 |  |
| set-dedupe-groupby-10k | 4 | isoloop-balancer | 3,774 | 3,770–3,779 | 3.06× | 0.82× | 1,000 | 2.8 | 2, 2, 2 |
| sort-numbers-10k | 1 | native-main | 228 | 228–228 | 1.00× | 1.01× | 4,000 | 14.6 |  |
| sort-numbers-10k | 1 | native-worker | 226 | 167–227 | 0.99× | 1.00× | 4,000 | 0.2 |  |
| sort-numbers-10k | 1 | isoloop-own | 227 | 226–227 | 0.99× | 1.00× | 4,100 | 0.1 |  |
| sort-numbers-10k | 4 | native-main | 246 | 246–246 | 1.00× | 0.27× | 4,000 | 217 |  |
| sort-numbers-10k | 4 | native-worker | 914 | 912–915 | 3.71× | 1.00× | 4,000 | 2.8 |  |
| sort-numbers-10k | 4 | isoloop-own | 912 | 912–913 | 3.70× | 1.00× | 4,000 | 2.2 |  |
| sort-numbers-10k | 4 | isoloop-one | 245 | 245–246 | 1.00× | 0.27× | 4,050 | 0.1 |  |
| sort-numbers-10k | 4 | isoloop-balancer | 904 | 863–907 | 3.67× | 0.99× | 4,000 | 2.7 | 4, 9, 2 |
| sort-objects-2k | 1 | native-main | 1,245 | 1,244–1,246 | 1.00× | 1.00× | 700 | 9.6 |  |
| sort-objects-2k | 1 | native-worker | 1,246 | 1,237–1,254 | 1.00× | 1.00× | 700 | 0.2 |  |
| sort-objects-2k | 1 | isoloop-own | 1,245 | 1,242–1,245 | 1.00× | 1.00× | 700 | 0.2 |  |
| sort-objects-2k | 4 | native-main | 1,334 | 1,324–1,339 | 1.00× | 0.27× | 700 | 203 |  |
| sort-objects-2k | 4 | native-worker | 4,983 | 4,982–4,989 | 3.73× | 1.00× | 700 | 2.1 |  |
| sort-objects-2k | 4 | isoloop-own | 4,999 | 4,996–5,013 | 3.75× | 1.00× | 700 | 2.4 |  |
| sort-objects-2k | 4 | isoloop-one | 1,336 | 1,332–1,336 | 1.00× | 0.27× | 700 | 0.1 |  |
| sort-objects-2k | 4 | isoloop-balancer | 4,901 | 4,900–4,913 | 3.67× | 0.98× | 700 | 2.6 | 2, 2, 2 |

### heavy

Operations per second, all copies together (median, min–max). × columns: against native-main and native-worker at the same n. Lateness: the main thread's 100 ms timer, p95.

| workload | n | placement | ops/s | min–max | × main | × worker | op p50 µs | lateness p95 ms | moves |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| map-insert-iterate-1m | 1 | native-main | 9.2 | 9.2–9.2 | 1.00× | 1.00× | 98,700 | 23.2 |  |
| map-insert-iterate-1m | 1 | native-worker | 9.2 | 9.2–9.2 | 1.00× | 1.00× | 98,600 | 0.1 |  |
| map-insert-iterate-1m | 1 | isoloop-own | 9.2 | 9.2–9.2 | 1.00× | 0.99× | 99,000 | 0.1 |  |
| map-insert-iterate-1m | 4 | native-main | 8.8 | 8.8–8.9 | 1.00× | 0.32× | 115,650 | 396 |  |
| map-insert-iterate-1m | 4 | native-worker | 27.2 | 27.2–27.3 | 3.10× | 1.00× | 139,600 | 2.1 |  |
| map-insert-iterate-1m | 4 | isoloop-own | 27.0 | 27.0–27.1 | 3.08× | 0.99× | 140,050 | 2.0 |  |
| map-insert-iterate-1m | 4 | isoloop-one | 8.6 | 8.6–8.6 | 0.98× | 0.32× | 117,050 | 0.1 |  |
| map-insert-iterate-1m | 4 | isoloop-balancer | 27.0 | 26.8–27.2 | 3.07× | 0.99× | 139,750 | 1.0 | 4, 2, 0 |
| matmul-300 | 1 | native-main | 21.7 | 21.7–21.8 | 1.00× | 1.00× | 43,900 | 84.3 |  |
| matmul-300 | 1 | native-worker | 21.7 | 21.6–21.7 | 1.00× | 1.00× | 43,900 | 0.1 |  |
| matmul-300 | 1 | isoloop-own | 21.7 | 21.7–21.7 | 1.00× | 1.00× | 43,900 | 0.1 |  |
| matmul-300 | 4 | native-main | 22.8 | 22.8–22.8 | 1.00× | 0.26× | 43,850 | 340 |  |
| matmul-300 | 4 | native-worker | 87.7 | 87.6–87.7 | 3.85× | 1.00× | 43,500 | 2.2 |  |
| matmul-300 | 4 | isoloop-own | 87.5 | 87.5–87.7 | 3.84× | 1.00× | 43,500 | 1.6 |  |
| matmul-300 | 4 | isoloop-one | 22.7 | 22.6–22.7 | 0.99× | 0.26× | 44,000 | 0.1 |  |
| matmul-300 | 4 | isoloop-balancer | 86.0 | 85.8–87.3 | 3.78× | 0.98× | 43,500 | 2.2 | 5, 4, 0 |
| sort-numbers-1m | 1 | native-main | 1.3 | 1.3–1.3 | 1.00× | 1.00× | 793,700 | 706 |  |
| sort-numbers-1m | 1 | native-worker | 1.3 | 1.3–1.3 | 1.00× | 1.00× | 794,400 | 0.1 |  |
| sort-numbers-1m | 1 | isoloop-own | 1.2 | 1.2–1.3 | 0.99× | 0.99× | 797,800 | 0.1 |  |
| sort-numbers-1m | 4 | native-main | 1.3 | 1.3–1.3 | 1.00× | 0.27× | 800,500 | 3,928 |  |
| sort-numbers-1m | 4 | native-worker | 4.7 | 4.7–4.7 | 3.77× | 1.00× | 837,300 | 1.2 |  |
| sort-numbers-1m | 4 | isoloop-own | 4.7 | 4.6–4.7 | 3.75× | 0.99× | 843,150 | 0.9 |  |
| sort-numbers-1m | 4 | isoloop-one | 1.2 | 1.2–1.2 | 0.97× | 0.26× | 811,950 | 0.1 |  |
| sort-numbers-1m | 4 | isoloop-balancer | 4.7 | 4.6–4.7 | 3.73× | 0.99× | 848,350 | 1.0 | 0, 0, 0 |
| sort-objects-200k | 1 | native-main | 7.0 | 7.0–7.0 | 1.00× | 1.00× | 138,200 | 46.4 |  |
| sort-objects-200k | 1 | native-worker | 6.9 | 6.9–6.9 | 1.00× | 1.00× | 138,800 | 0.1 |  |
| sort-objects-200k | 1 | isoloop-own | 6.9 | 6.9–6.9 | 0.99× | 1.00× | 139,400 | 0.1 |  |
| sort-objects-200k | 4 | native-main | 7.2 | 7.2–7.3 | 1.00× | 0.30× | 137,800 | 461 |  |
| sort-objects-200k | 4 | native-worker | 24.3 | 24.3–24.4 | 3.36× | 1.00× | 158,450 | 2.0 |  |
| sort-objects-200k | 4 | isoloop-own | 24.3 | 24.3–24.4 | 3.36× | 1.00× | 158,400 | 1.9 |  |
| sort-objects-200k | 4 | isoloop-one | 7.1 | 7.0–7.1 | 0.98× | 0.29× | 139,850 | 0.1 |  |
| sort-objects-200k | 4 | isoloop-balancer | 24.1 | 24.1–24.2 | 3.33× | 0.99× | 159,300 | 1.8 | 0, 0, 0 |
| sort-typed-1m | 1 | native-main | 4.6 | 4.6–4.6 | 1.00× | 1.00× | 211,900 | 118 |  |
| sort-typed-1m | 1 | native-worker | 4.6 | 4.6–4.6 | 1.00× | 1.00× | 211,600 | 0.1 |  |
| sort-typed-1m | 1 | isoloop-own | 4.6 | 4.6–4.6 | 1.00× | 1.00× | 211,300 | 0.1 |  |
| sort-typed-1m | 4 | native-main | 4.7 | 4.7–4.7 | 1.00× | 0.25× | 212,350 | 761 |  |
| sort-typed-1m | 4 | native-worker | 18.5 | 18.5–18.5 | 3.94× | 1.00× | 210,900 | 1.6 |  |
| sort-typed-1m | 4 | isoloop-own | 18.5 | 18.5–18.5 | 3.94× | 1.00× | 210,900 | 1.1 |  |
| sort-typed-1m | 4 | isoloop-one | 4.7 | 4.7–4.7 | 1.00× | 0.25× | 212,100 | 0.1 |  |
| sort-typed-1m | 4 | isoloop-balancer | 18.6 | 18.5–18.6 | 3.95× | 1.00× | 211,050 | 1.0 | 0, 0, 0 |
| structured-clone-5mb | 1 | native-main | 7.2 | 7.2–7.3 | 1.00× | 1.00× | 125,300 | 87.7 |  |
| structured-clone-5mb | 1 | native-worker | 7.2 | 7.2–7.2 | 1.00× | 1.00× | 126,000 | 0.1 |  |
| structured-clone-5mb | 1 | isoloop-own | 6.3 | 6.3–6.3 | 0.88× | 0.88× | 151,000 | 0.5 |  |
| structured-clone-5mb | 4 | native-main | 7.7 | 7.7–7.7 | 1.00× | 0.31× | 127,750 | 470 |  |
| structured-clone-5mb | 4 | native-worker | 25.1 | 25.0–25.2 | 3.26× | 1.00× | 145,050 | 2.7 |  |
| structured-clone-5mb | 4 | isoloop-own | 20.5 | 20.5–20.5 | 2.67× | 0.82× | 186,800 | 2.6 |  |
| structured-clone-5mb | 4 | isoloop-one | 6.7 | 6.6–6.7 | 0.87× | 0.27× | 148,900 | 0.4 |  |
| structured-clone-5mb | 4 | isoloop-balancer | 20.5 | 20.4–20.5 | 2.67× | 0.82× | 185,850 | 2.2 | 0, 0, 0 |

### The balancer scenario: 2 heavy copies + 6 cheap

Operations per second per copy (median over rounds), and the moves inside the window.

| copy | isoloop-balancer | isoloop-one | isoloop-own |
| --- | --- | --- | --- |
| c1-sort-typed-1m | 3.7 | 1.5 | 2.5 |
| c2-structured-clone-5mb | 4.4 | 1.5 | 3.2 |
| c3-map-get-set | 205,909 | 49,100 | 308,122 |
| c4-set-add-has-delete | 125,603 | 15,675 | 99,707 |
| c5-array-push-pop-indexof | 632,468 | 134,984 | 631,117 |
| c6-object-read-write | 147,587 | 35,605 | 225,940 |
| c7-small-filter-map | 194,038 | 49,586 | 316,694 |
| c8-map-get-set | 208,962 | 48,755 | 305,927 |
| workers at the end (pools) | 5.0 | 1.0 | 8.0 |
| main-thread lateness p95 ms | 1.9 | 0.1 | 1.6 |

<details><summary>Balancer events and pools at the end</summary>

Round 1: pools {"c1-sort-typed-1m":"balancer-quarantine-2","c2-structured-clone-5mb":"balancer-quarantine-3","c3-map-get-set":"balancer-quarantine-4","c4-set-add-has-delete":"balancer-1","c5-array-push-pop-indexof":"balancer-quarantine-1","c6-object-read-write":"balancer-1","c7-small-filter-map":"balancer-1","c8-map-get-set":"balancer-quarantine-1"}

- -29.2 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-1","lagMs":687.0999999046326,"action":"noted"}
- -26.7 s move c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.4 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.4 s move c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.2 s move c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s move c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s arrived c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513.3000001907349}
- -26.2 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513.5999999046326}
- -26.2 s arrived c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513.5}
- -26.2 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513.5}
- -26.2 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":680.9000000953674}
- -26.2 s arrived c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":680.9000000953674}
- -26.0 s arrived c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","costMs":570.2000002861023}
- -26.0 s arrived c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","costMs":570.0999999046326}
- -25.8 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","reason":"bisect"}
- -25.6 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","costMs":400.19999980926514}
- -25.5 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-2","lagMs":599.8999996185303,"action":"quarantined"}
- -25.5 s move c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -25.3 s arrived c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-1","costMs":312.19999980926514}
- -24.1 s behind c1-sort-typed-1m {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c3-map-get-set {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c4-set-add-has-delete {"pool":"balancer-quarantine-2","backlog":0}
- -23.0 s move c7-small-filter-map {"from":"balancer-quarantine-3","to":"balancer-1","reason":"measured"}
- -22.9 s arrived c7-small-filter-map {"from":"balancer-quarantine-3","to":"balancer-1","costMs":186.09999990463257}
- -22.7 s move c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-3","reason":"spike"}
- -22.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s move c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.5 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -22.5 s arrived c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-3","costMs":349.5}
- -22.3 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","costMs":797.4000000953674}
- -22.3 s arrived c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","costMs":797.2999997138977}
- -22.3 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","costMs":797.1999998092651}
- -22.3 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","costMs":297.5}
- -22.0 s move c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -21.8 s arrived c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","costMs":256.90000009536743}
- -21.7 s move c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -21.7 s move c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -21.7 s move c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -21.4 s arrived c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-4","costMs":876}
- -21.4 s arrived c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","costMs":876}
- -21.4 s arrived c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","costMs":876.0999999046326}
- -21.1 s move c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -20.9 s move c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -20.9 s arrived c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","costMs":367.5}
- -20.9 s arrived c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-1","costMs":367.40000009536743}
- -20.9 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-4","lagMs":422.5,"action":"noted"}
- -20.2 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- -20.2 s behind c8-map-get-set {"pool":"balancer-quarantine-1","backlog":0}
- -18.0 s move c3-map-get-set {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -18.0 s move c4-set-add-has-delete {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -18.0 s arrived c3-map-get-set {"from":"balancer-quarantine-4","to":"balancer-1","costMs":88.5}
- -18.0 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-4","to":"balancer-1","costMs":88.5}
- -17.8 s move c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -17.7 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-1","costMs":345.2000002861023}
- -17.6 s move c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -17.5 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- -17.2 s arrived c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-4","costMs":500.69999980926514}
- -16.9 s move c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -16.8 s arrived c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","costMs":897}
- -16.8 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-4","lagMs":302.09999990463257,"action":"quarantined"}
- 5.9 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-4","backlog":0}
- 5.9 s behind c3-map-get-set {"pool":"balancer-quarantine-4","backlog":0}
- 7.5 s move c6-object-read-write {"from":"balancer-quarantine-3","to":"balancer-1","reason":"steady"}
- 7.6 s arrived c6-object-read-write {"from":"balancer-quarantine-3","to":"balancer-1","costMs":127.80000019073486}
- 7.8 s move c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-quarantine-3","reason":"bisect"}
- 8.0 s behind c4-set-add-has-delete {"pool":"balancer-1","backlog":0}
- 8.0 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 8.1 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-quarantine-3","costMs":554}
- 12.2 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 12.2 s behind c8-map-get-set {"pool":"balancer-quarantine-1","backlog":0}
- 12.6 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 38.0 s behind c4-set-add-has-delete {"pool":"balancer-1","backlog":0}
- 38.0 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 42.3 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 42.3 s behind c8-map-get-set {"pool":"balancer-quarantine-1","backlog":0}
- 42.9 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 68.0 s behind c4-set-add-has-delete {"pool":"balancer-1","backlog":0}
- 68.0 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 72.9 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 75.7 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 75.7 s behind c8-map-get-set {"pool":"balancer-quarantine-1","backlog":0}
- 98.2 s behind c4-set-add-has-delete {"pool":"balancer-1","backlog":0}
- 98.2 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 103.2 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 108.4 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 108.4 s behind c8-map-get-set {"pool":"balancer-quarantine-1","backlog":0}

Round 2: pools {"c1-sort-typed-1m":"balancer-quarantine-2","c2-structured-clone-5mb":"balancer-quarantine-3","c3-map-get-set":"balancer-1","c4-set-add-has-delete":"balancer-quarantine-4","c5-array-push-pop-indexof":"balancer-quarantine-1","c6-object-read-write":"balancer-1","c7-small-filter-map":"balancer-quarantine-3","c8-map-get-set":"balancer-1"}

- -29.2 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-1","lagMs":683.9000000953674,"action":"noted"}
- -26.7 s move c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.4 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.4 s move c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.2 s arrived c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513.4000000953674}
- -26.2 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1513}
- -26.2 s arrived c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1517.3000001907349}
- -26.2 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1517.1999998092651}
- -26.2 s move c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s move c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":679.7999997138977}
- -26.2 s arrived c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":679.6999998092651}
- -26.0 s arrived c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-1","costMs":582.7000002861023}
- -26.0 s arrived c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","costMs":582.5999999046326}
- -25.8 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","reason":"bisect"}
- -25.6 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","costMs":400.30000019073486}
- -25.5 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-2","lagMs":595.5,"action":"quarantined"}
- -24.4 s behind c1-sort-typed-1m {"pool":"balancer-quarantine-2","backlog":0}
- -24.4 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-2","backlog":0}
- -24.4 s behind c3-map-get-set {"pool":"balancer-quarantine-2","backlog":0}
- -24.4 s behind c4-set-add-has-delete {"pool":"balancer-quarantine-2","backlog":0}
- -23.3 s move c7-small-filter-map {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -23.1 s arrived c7-small-filter-map {"from":"balancer-1","to":"balancer-quarantine-1","costMs":252.19999980926514}
- -23.0 s move c6-object-read-write {"from":"balancer-quarantine-3","to":"balancer-1","reason":"measured"}
- -22.9 s move c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.9 s arrived c6-object-read-write {"from":"balancer-quarantine-3","to":"balancer-1","costMs":193.59999990463257}
- -22.9 s arrived c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","costMs":193.7000002861023}
- -22.7 s move c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-3","reason":"spike"}
- -22.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","costMs":396.09999990463257}
- -22.5 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -22.5 s arrived c8-map-get-set {"from":"balancer-1","to":"balancer-quarantine-3","costMs":363}
- -22.5 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","costMs":102.09999990463257}
- -22.3 s move c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -22.3 s move c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -22.3 s behind c5-array-push-pop-indexof {"pool":"balancer-1","backlog":0}
- -22.3 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- -22.2 s move c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.0 s arrived c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","costMs":468.59999990463257}
- -22.0 s arrived c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-4","costMs":468.69999980926514}
- -21.7 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","costMs":1379}
- -20.0 s move c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -19.8 s arrived c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-1","costMs":230.69999980926514}
- -19.6 s move c7-small-filter-map {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -19.4 s arrived c7-small-filter-map {"from":"balancer-1","to":"balancer-quarantine-1","costMs":386.19999980926514}
- -19.3 s move c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -19.3 s arrived c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-1","costMs":489.3999996185303}
- -19.3 s move c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -19.3 s arrived c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","costMs":305.8999996185303}
- -19.0 s move c3-map-get-set {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -19.0 s arrived c3-map-get-set {"from":"balancer-quarantine-4","to":"balancer-1","costMs":101.19999980926514}
- -18.9 s move c4-set-add-has-delete {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -18.9 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-1","lagMs":266.40000009536743,"action":"noted"}
- -18.8 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-4","to":"balancer-1","costMs":305.2000002861023}
- -18.0 s behind c7-small-filter-map {"pool":"balancer-quarantine-1","backlog":0}
- -18.0 s move c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -18.0 s move c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","reason":"bisect"}
- -17.7 s arrived c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-4","costMs":473.09999990463257}
- -17.7 s arrived c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-4","costMs":473.30000019073486}
- -15.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -15.7 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-1","costMs":370.3999996185303}
- -15.3 s spike c2-structured-clone-5mb {"pool":"balancer-1","lagMs":334.5,"action":"quarantined"}
- -15.1 s move c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-1","reason":"spike"}
- -15.0 s arrived c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-1","costMs":215.5}
- -14.6 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-1","lagMs":277,"action":"quarantined"}
- -14.5 s move c6-object-read-write {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -14.4 s arrived c6-object-read-write {"from":"balancer-quarantine-4","to":"balancer-1","costMs":209.69999980926514}
- -14.3 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-1","lagMs":190.90000009536743,"action":"quarantined"}
- 5.9 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 5.9 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-1","backlog":0}
- 7.4 s move c8-map-get-set {"from":"balancer-quarantine-3","to":"balancer-1","reason":"steady"}
- 7.5 s arrived c8-map-get-set {"from":"balancer-quarantine-3","to":"balancer-1","costMs":42}
- 8.0 s move c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- 8.0 s move c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- 8.0 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 8.0 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 8.3 s arrived c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":739.7000002861023}
- 8.3 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":739.7000002861023}
- 8.7 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-3","lagMs":320.59999990463257,"action":"quarantined"}
- 12.1 s behind c7-small-filter-map {"pool":"balancer-quarantine-3","backlog":0}
- 35.9 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-3","backlog":0}
- 35.9 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 38.2 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 38.2 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 42.4 s behind c7-small-filter-map {"pool":"balancer-quarantine-3","backlog":0}
- 66.2 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 66.4 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-3","backlog":0}
- 68.2 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 68.2 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 72.4 s behind c7-small-filter-map {"pool":"balancer-quarantine-3","backlog":0}
- 96.2 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 96.4 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-3","backlog":0}
- 98.4 s behind c6-object-read-write {"pool":"balancer-1","backlog":0}
- 98.4 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 102.4 s behind c7-small-filter-map {"pool":"balancer-quarantine-3","backlog":0}

Round 3: pools {"c1-sort-typed-1m":"balancer-quarantine-2","c2-structured-clone-5mb":"balancer-quarantine-3","c3-map-get-set":"balancer-1","c4-set-add-has-delete":"balancer-quarantine-4","c5-array-push-pop-indexof":"balancer-quarantine-1","c6-object-read-write":"balancer-quarantine-1","c7-small-filter-map":"balancer-1","c8-map-get-set":"balancer-1"}

- -29.2 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-1","lagMs":685.5999999046326,"action":"noted"}
- -26.7 s move c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","reason":"bisect"}
- -26.4 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.4 s move c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","reason":"bisect"}
- -26.2 s move c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s move c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -26.2 s arrived c1-sort-typed-1m {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1520.7999997138977}
- -26.2 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1520.4000000953674}
- -26.2 s arrived c3-map-get-set {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1520.4000000953674}
- -26.2 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-1","to":"balancer-quarantine-2","costMs":1520.4000000953674}
- -26.2 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":683}
- -26.2 s arrived c7-small-filter-map {"from":"balancer-quarantine-1","to":"balancer-quarantine-3","costMs":682.9000000953674}
- -26.0 s arrived c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","costMs":571.2999997138977}
- -26.0 s arrived c8-map-get-set {"from":"balancer-quarantine-1","to":"balancer-1","costMs":571.1999998092651}
- -25.8 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","reason":"bisect"}
- -25.6 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","costMs":396.59999990463257}
- -25.5 s spike c1-sort-typed-1m {"pool":"balancer-quarantine-2","lagMs":605.8000001907349,"action":"quarantined"}
- -25.5 s move c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -25.3 s arrived c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-1","costMs":327.59999990463257}
- -24.1 s behind c1-sort-typed-1m {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c2-structured-clone-5mb {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c3-map-get-set {"pool":"balancer-quarantine-2","backlog":0}
- -24.1 s behind c4-set-add-has-delete {"pool":"balancer-quarantine-2","backlog":0}
- -23.1 s move c7-small-filter-map {"from":"balancer-quarantine-3","to":"balancer-1","reason":"measured"}
- -22.9 s arrived c7-small-filter-map {"from":"balancer-quarantine-3","to":"balancer-1","costMs":192.40000009536743}
- -22.7 s move c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s move c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s move c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","reason":"measured"}
- -22.7 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-2","to":"balancer-1","costMs":394.69999980926514}
- -22.7 s arrived c3-map-get-set {"from":"balancer-quarantine-2","to":"balancer-1","costMs":394.69999980926514}
- -22.7 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-2","to":"balancer-1","costMs":394.59999990463257}
- -22.6 s move c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-3","reason":"bisect"}
- -22.6 s move c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-3","reason":"bisect"}
- -22.6 s move c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-3","reason":"bisect"}
- -22.5 s move c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","reason":"measured"}
- -22.5 s arrived c5-array-push-pop-indexof {"from":"balancer-quarantine-4","to":"balancer-1","costMs":48.80000019073486}
- -22.2 s arrived c2-structured-clone-5mb {"from":"balancer-1","to":"balancer-quarantine-3","costMs":431.40000009536743}
- -22.2 s arrived c4-set-add-has-delete {"from":"balancer-1","to":"balancer-quarantine-3","costMs":431.5}
- -22.2 s arrived c3-map-get-set {"from":"balancer-1","to":"balancer-quarantine-3","costMs":431.5}
- -22.1 s move c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","reason":"measured"}
- -21.9 s arrived c6-object-read-write {"from":"balancer-quarantine-1","to":"balancer-1","costMs":123.2000002861023}
- -21.8 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-3","lagMs":382.19999980926514,"action":"noted"}
- -21.2 s move c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -21.2 s move c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","reason":"bisect"}
- -20.9 s arrived c6-object-read-write {"from":"balancer-1","to":"balancer-quarantine-1","costMs":614.7999997138977}
- -20.9 s arrived c5-array-push-pop-indexof {"from":"balancer-1","to":"balancer-quarantine-1","costMs":615}
- -20.9 s move c2-structured-clone-5mb {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","reason":"bisect"}
- -20.9 s move c4-set-add-has-delete {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","reason":"bisect"}
- -20.6 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","costMs":606}
- -20.6 s arrived c4-set-add-has-delete {"from":"balancer-quarantine-3","to":"balancer-quarantine-4","costMs":605.9000000953674}
- -20.5 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- -20.5 s behind c6-object-read-write {"pool":"balancer-quarantine-1","backlog":0}
- -20.1 s spike c2-structured-clone-5mb {"pool":"balancer-quarantine-4","lagMs":366.09999990463257,"action":"quarantined"}
- -19.8 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- -19.8 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- -19.0 s move c3-map-get-set {"from":"balancer-quarantine-3","to":"balancer-1","reason":"measured"}
- -18.9 s arrived c3-map-get-set {"from":"balancer-quarantine-3","to":"balancer-1","costMs":113.2000002861023}
- -18.5 s move c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-quarantine-3","reason":"bisect"}
- -18.1 s arrived c2-structured-clone-5mb {"from":"balancer-quarantine-4","to":"balancer-quarantine-3","costMs":571.2999997138977}
- 5.9 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 10.4 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 10.4 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 11.0 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 11.0 s behind c6-object-read-write {"pool":"balancer-quarantine-1","backlog":0}
- 36.0 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 40.4 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 40.4 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 41.4 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 41.4 s behind c6-object-read-write {"pool":"balancer-quarantine-1","backlog":0}
- 66.2 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 70.8 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 70.8 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 72.4 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 72.4 s behind c6-object-read-write {"pool":"balancer-quarantine-1","backlog":0}
- 96.4 s behind c3-map-get-set {"pool":"balancer-1","backlog":0}
- 100.9 s behind c7-small-filter-map {"pool":"balancer-1","backlog":0}
- 100.9 s behind c8-map-get-set {"pool":"balancer-1","backlog":0}
- 105.4 s behind c5-array-push-pop-indexof {"pool":"balancer-quarantine-1","backlog":0}
- 105.4 s behind c6-object-read-write {"pool":"balancer-quarantine-1","backlog":0}

</details>

