# Isoloop 0.1.0 → 0.2.0-next.1: what changed

Before: `base` (Isoloop 0.1.0, js-bench `e5dcf86`). After: `base` (Isoloop 0.2.0-next.1, js-bench `null`). Figures are operations per second, the median over rounds. A change counts when it's bigger than 3 % or the spread between rounds, whichever is larger.

## In short

- **1 of 71 Isoloop figures changed** beyond the noise: 1 faster, 0 slower.
- **The native figures held** (68 compared), so the machine and browser behaved the same.

## What changed

- **sort-numbers-10k, 4 copies, Isoloop balancer:** 858 → 904 ops/s (+5.4 %, faster). As a share of plain Workers: 94 % → 99 %.

## Every figure

| workload | placement | 0.1.0 ops/s | 0.2.0-next.1 ops/s | change | noise | share of plain Workers |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| array-push-pop-indexof, 1 copy | Isoloop, a worker each | 1,267,696 | 1,262,253 | −0.4 % | ±3.0 % | 100 % → 100 % |
| array-push-pop-indexof, 1 copy | main thread | 1,263,661 | 1,259,759 | −0.3 % | ±3.0 % |  |
| array-push-pop-indexof, 1 copy | plain Workers | 1,268,952 | 1,256,314 | −1.0 % | ±4.8 % |  |
| array-push-pop-indexof, 4 copies | Isoloop balancer | 4,846,210 | 4,877,349 | +0.6 % | ±7.5 % | 98 % → 97 % |
| array-push-pop-indexof, 4 copies | Isoloop, one shared worker | 1,614,712 | 1,606,870 | −0.5 % | ±3.0 % | 33 % → 32 % |
| array-push-pop-indexof, 4 copies | Isoloop, a worker each | 4,967,186 | 5,060,754 | +1.9 % | ±3.8 % | 100 % → 100 % |
| array-push-pop-indexof, 4 copies | main thread | 1,625,485 | 1,633,764 | +0.5 % | ±3.0 % |  |
| array-push-pop-indexof, 4 copies | plain Workers | 4,952,607 | 5,040,065 | +1.8 % | ±5.7 % |  |
| filter-map-reduce-10k, 1 copy | Isoloop, a worker each | 2,608 | 2,596 | −0.4 % | ±3.0 % | 100 % → 100 % |
| filter-map-reduce-10k, 1 copy | main thread | 2,600 | 2,596 | −0.2 % | ±3.0 % |  |
| filter-map-reduce-10k, 1 copy | plain Workers | 2,606 | 2,596 | −0.4 % | ±3.0 % |  |
| filter-map-reduce-10k, 4 copies | Isoloop balancer | 16,533 | 15,417 | −6.7 % | ±11.5 % | 157 % → 146 % |
| filter-map-reduce-10k, 4 copies | Isoloop, one shared worker | 4,654 | 4,635 | −0.4 % | ±5.3 % | 44 % → 44 % |
| filter-map-reduce-10k, 4 copies | Isoloop, a worker each | 10,529 | 10,528 | −0.0 % | ±3.0 % | 100 % → 100 % |
| filter-map-reduce-10k, 4 copies | main thread | 2,806 | 2,805 | −0.0 % | ±3.0 % |  |
| filter-map-reduce-10k, 4 copies | plain Workers | 10,541 | 10,556 | +0.1 % | ±3.0 % |  |
| json-roundtrip-50kb, 1 copy | Isoloop, a worker each | 3,108 | 3,107 | −0.0 % | ±6.7 % | 99 % → 99 % |
| json-roundtrip-50kb, 1 copy | main thread | 3,236 | 3,229 | −0.2 % | ±3.0 % |  |
| json-roundtrip-50kb, 1 copy | plain Workers | 3,139 | 3,152 | +0.4 % | ±3.0 % |  |
| json-roundtrip-50kb, 4 copies | Isoloop balancer | 12,444 | 12,484 | +0.3 % | ±3.0 % | 98 % → 98 % |
| json-roundtrip-50kb, 4 copies | Isoloop, one shared worker | 3,451 | 3,471 | +0.6 % | ±3.0 % | 27 % → 27 % |
| json-roundtrip-50kb, 4 copies | Isoloop, a worker each | 12,474 | 12,557 | +0.7 % | ±3.0 % | 98 % → 99 % |
| json-roundtrip-50kb, 4 copies | main thread | 3,492 | 3,468 | −0.7 % | ±3.0 % |  |
| json-roundtrip-50kb, 4 copies | plain Workers | 12,675 | 12,682 | +0.1 % | ±3.0 % |  |
| map-build-lookup-10k, 1 copy | Isoloop, a worker each | 1,034 | 1,036 | +0.2 % | ±3.0 % | 100 % → 100 % |
| map-build-lookup-10k, 1 copy | main thread | 1,034 | 1,035 | +0.1 % | ±3.0 % |  |
| map-build-lookup-10k, 1 copy | plain Workers | 1,034 | 1,033 | −0.1 % | ±3.0 % |  |
| map-build-lookup-10k, 4 copies | Isoloop balancer | 3,979 | 4,009 | +0.8 % | ±3.0 % | 98 % → 99 % |
| map-build-lookup-10k, 4 copies | Isoloop, one shared worker | 1,114 | 1,114 | +0.1 % | ±3.0 % | 27 % → 27 % |
| map-build-lookup-10k, 4 copies | Isoloop, a worker each | 4,051 | 4,048 | −0.1 % | ±3.0 % | 100 % → 100 % |
| map-build-lookup-10k, 4 copies | main thread | 1,119 | 1,118 | −0.0 % | ±3.0 % |  |
| map-build-lookup-10k, 4 copies | plain Workers | 4,069 | 4,065 | −0.1 % | ±3.0 % |  |
| map-get-set, 1 copy | Isoloop, a worker each | 606,349 | 600,915 | −0.9 % | ±3.0 % | 100 % → 100 % |
| map-get-set, 1 copy | main thread | 602,720 | 601,658 | −0.2 % | ±3.0 % |  |
| map-get-set, 1 copy | plain Workers | 604,721 | 601,552 | −0.5 % | ±3.0 % |  |
| map-get-set, 4 copies | Isoloop balancer | 2,349,932 | 2,305,053 | −1.9 % | ±3.0 % | 97 % → 95 % |
| map-get-set, 4 copies | Isoloop, one shared worker | 615,402 | 612,296 | −0.5 % | ±3.0 % | 25 % → 25 % |
| map-get-set, 4 copies | Isoloop, a worker each | 2,429,644 | 2,429,458 | −0.0 % | ±3.0 % | 100 % → 100 % |
| map-get-set, 4 copies | main thread | 619,093 | 619,819 | +0.1 % | ±3.0 % |  |
| map-get-set, 4 copies | plain Workers | 2,430,537 | 2,428,006 | −0.1 % | ±3.0 % |  |
| map-insert-iterate-1m, 1 copy | Isoloop, a worker each | 9.2 | 9.2 | +0.0 % | ±3.0 % | 99 % → 99 % |
| map-insert-iterate-1m, 1 copy | main thread | 9.2 | 9.2 | −0.2 % | ±3.0 % |  |
| map-insert-iterate-1m, 1 copy | plain Workers | 9.2 | 9.2 | +0.0 % | ±3.0 % |  |
| map-insert-iterate-1m, 4 copies | Isoloop balancer | 26.3 | 27.0 | +2.6 % | ±3.5 % | 96 % → 99 % |
| map-insert-iterate-1m, 4 copies | Isoloop, one shared worker | 8.6 | 8.6 | +0.0 % | ±3.0 % | 32 % → 32 % |
| map-insert-iterate-1m, 4 copies | Isoloop, a worker each | 27.0 | 27.0 | +0.2 % | ±3.0 % | 99 % → 99 % |
| map-insert-iterate-1m, 4 copies | main thread | 8.8 | 8.8 | +0.0 % | ±3.0 % |  |
| map-insert-iterate-1m, 4 copies | plain Workers | 27.3 | 27.2 | −0.2 % | ±3.0 % |  |
| matmul-300, 1 copy | Isoloop, a worker each | 21.8 | 21.7 | −0.5 % | ±3.0 % | 100 % → 100 % |
| matmul-300, 1 copy | main thread | 21.8 | 21.7 | −0.3 % | ±3.0 % |  |
| matmul-300, 1 copy | plain Workers | 21.8 | 21.7 | −0.5 % | ±3.0 % |  |
| matmul-300, 4 copies | Isoloop balancer | 86.6 | 86.0 | −0.7 % | ±3.0 % | 99 % → 98 % |
| matmul-300, 4 copies | Isoloop, one shared worker | 22.8 | 22.7 | −0.4 % | ±3.0 % | 26 % → 26 % |
| matmul-300, 4 copies | Isoloop, a worker each | 87.7 | 87.5 | −0.2 % | ±3.0 % | 100 % → 100 % |
| matmul-300, 4 copies | main thread | 22.8 | 22.8 | −0.2 % | ±3.0 % |  |
| matmul-300, 4 copies | plain Workers | 87.5 | 87.7 | +0.1 % | ±3.0 % |  |
| object-read-write, 1 copy | Isoloop, a worker each | 457,348 | 463,692 | +1.4 % | ±3.0 % | 99 % → 100 % |
| object-read-write, 1 copy | main thread | 463,053 | 462,706 | −0.1 % | ±3.0 % |  |
| object-read-write, 1 copy | plain Workers | 464,202 | 463,910 | −0.1 % | ±3.0 % |  |
| object-read-write, 4 copies | Isoloop balancer | 1,785,632 | 1,811,343 | +1.4 % | ±3.0 % | 97 % → 99 % |
| object-read-write, 4 copies | Isoloop, one shared worker | 492,599 | 487,791 | −1.0 % | ±3.0 % | 27 % → 27 % |
| object-read-write, 4 copies | Isoloop, a worker each | 1,811,044 | 1,810,643 | −0.0 % | ±3.0 % | 99 % → 99 % |
| object-read-write, 4 copies | main thread | 491,939 | 486,826 | −1.0 % | ±3.0 % |  |
| object-read-write, 4 copies | plain Workers | 1,831,859 | 1,824,596 | −0.4 % | ±3.0 % |  |
| scenario-mixed | Isoloop balancer | 1,734,621 | 1,618,405 | −6.7 % | ±13.2 % |  |
| scenario-mixed | Isoloop, one shared worker | 333,995 | 333,948 | −0.0 % | ±4.0 % |  |
| scenario-mixed | Isoloop, a worker each | 1,889,581 | 1,890,315 | +0.0 % | ±15.3 % |  |
| set-add-has-delete, 1 copy | Isoloop, a worker each | 194,390 | 194,060 | −0.2 % | ±3.0 % | 100 % → 100 % |
| set-add-has-delete, 1 copy | main thread | 194,253 | 193,703 | −0.3 % | ±3.0 % |  |
| set-add-has-delete, 1 copy | plain Workers | 193,757 | 193,693 | −0.0 % | ±3.0 % |  |
| set-add-has-delete, 4 copies | Isoloop balancer | 757,550 | 763,443 | +0.8 % | ±3.0 % | 98 % → 98 % |
| set-add-has-delete, 4 copies | Isoloop, one shared worker | 205,320 | 205,257 | −0.0 % | ±3.0 % | 26 % → 26 % |
| set-add-has-delete, 4 copies | Isoloop, a worker each | 776,560 | 774,347 | −0.3 % | ±3.0 % | 100 % → 100 % |
| set-add-has-delete, 4 copies | main thread | 204,237 | 204,307 | +0.0 % | ±3.0 % |  |
| set-add-has-delete, 4 copies | plain Workers | 776,657 | 775,880 | −0.1 % | ±3.0 % |  |
| set-dedupe-groupby-10k, 1 copy | Isoloop, a worker each | 1,139 | 1,135 | −0.4 % | ±3.0 % | 100 % → 100 % |
| set-dedupe-groupby-10k, 1 copy | main thread | 1,137 | 1,136 | −0.1 % | ±3.0 % |  |
| set-dedupe-groupby-10k, 1 copy | plain Workers | 1,138 | 1,136 | −0.2 % | ±3.0 % |  |
| set-dedupe-groupby-10k, 4 copies | Isoloop balancer | 3,685 | 3,774 | +2.4 % | ±3.0 % | 80 % → 82 % |
| set-dedupe-groupby-10k, 4 copies | Isoloop, one shared worker | 1,029 | 1,028 | −0.1 % | ±3.0 % | 22 % → 22 % |
| set-dedupe-groupby-10k, 4 copies | Isoloop, a worker each | 4,569 | 4,569 | +0.0 % | ±3.0 % | 99 % → 100 % |
| set-dedupe-groupby-10k, 4 copies | main thread | 1,237 | 1,232 | −0.4 % | ±3.0 % |  |
| set-dedupe-groupby-10k, 4 copies | plain Workers | 4,593 | 4,592 | −0.0 % | ±3.0 % |  |
| small-filter-map, 1 copy | Isoloop, a worker each | 618,392 | 627,627 | +1.5 % | ±3.0 % | 98 % → 100 % |
| small-filter-map, 1 copy | main thread | 651,849 | 648,586 | −0.5 % | ±3.0 % |  |
| small-filter-map, 1 copy | plain Workers | 633,213 | 630,485 | −0.4 % | ±72.4 % |  |
| small-filter-map, 4 copies | Isoloop balancer | 2,552,528 | 2,531,533 | −0.8 % | ±3.0 % | 101 % → 101 % |
| small-filter-map, 4 copies | Isoloop, one shared worker | 682,549 | 687,821 | +0.8 % | ±3.0 % | 27 % → 27 % |
| small-filter-map, 4 copies | Isoloop, a worker each | 2,553,358 | 2,539,164 | −0.6 % | ±3.0 % | 101 % → 101 % |
| small-filter-map, 4 copies | main thread | 712,531 | 707,739 | −0.7 % | ±3.1 % |  |
| small-filter-map, 4 copies | plain Workers | 2,521,966 | 2,517,781 | −0.2 % | ±6.9 % |  |
| sort-numbers-10k, 1 copy | Isoloop, a worker each | 227 | 227 | −0.1 % | ±3.0 % | 100 % → 100 % |
| sort-numbers-10k, 1 copy | main thread | 228 | 228 | +0.1 % | ±3.0 % |  |
| sort-numbers-10k, 1 copy | plain Workers | 227 | 226 | −0.6 % | ±26.8 % |  |
| sort-numbers-10k, 4 copies | Isoloop balancer | 858 | 904 | **+5.4 %** | ±4.8 % | 94 % → 99 % |
| sort-numbers-10k, 4 copies | Isoloop, one shared worker | 246 | 245 | −0.1 % | ±3.0 % | 27 % → 27 % |
| sort-numbers-10k, 4 copies | Isoloop, a worker each | 910 | 912 | +0.3 % | ±3.0 % | 100 % → 100 % |
| sort-numbers-10k, 4 copies | main thread | 247 | 246 | −0.4 % | ±3.0 % |  |
| sort-numbers-10k, 4 copies | plain Workers | 914 | 914 | +0.0 % | ±3.0 % |  |
| sort-numbers-1m, 1 copy | Isoloop, a worker each | 1.3 | 1.2 | −1.3 % | ±3.0 % | 100 % → 99 % |
| sort-numbers-1m, 1 copy | main thread | 1.3 | 1.3 | +0.0 % | ±3.0 % |  |
| sort-numbers-1m, 1 copy | plain Workers | 1.3 | 1.3 | +0.0 % | ±3.0 % |  |
| sort-numbers-1m, 4 copies | Isoloop balancer | 4.7 | 4.7 | +0.0 % | ±3.0 % | 100 % → 99 % |
| sort-numbers-1m, 4 copies | Isoloop, one shared worker | 1.2 | 1.2 | +0.0 % | ±3.0 % | 26 % → 26 % |
| sort-numbers-1m, 4 copies | Isoloop, a worker each | 4.7 | 4.7 | −0.4 % | ±3.0 % | 100 % → 99 % |
| sort-numbers-1m, 4 copies | main thread | 1.3 | 1.3 | +0.0 % | ±3.0 % |  |
| sort-numbers-1m, 4 copies | plain Workers | 4.7 | 4.7 | +0.7 % | ±3.0 % |  |
| sort-objects-200k, 1 copy | Isoloop, a worker each | 6.9 | 6.9 | −0.2 % | ±3.0 % | 100 % → 100 % |
| sort-objects-200k, 1 copy | main thread | 7.0 | 7.0 | −0.5 % | ±3.0 % |  |
| sort-objects-200k, 1 copy | plain Workers | 6.9 | 6.9 | +0.0 % | ±3.0 % |  |
| sort-objects-200k, 4 copies | Isoloop balancer | 23.9 | 24.1 | +0.6 % | ±3.0 % | 98 % → 99 % |
| sort-objects-200k, 4 copies | Isoloop, one shared worker | 7.1 | 7.1 | −0.2 % | ±3.0 % | 29 % → 29 % |
| sort-objects-200k, 4 copies | Isoloop, a worker each | 24.3 | 24.3 | +0.3 % | ±3.0 % | 100 % → 100 % |
| sort-objects-200k, 4 copies | main thread | 7.3 | 7.2 | −0.2 % | ±3.0 % |  |
| sort-objects-200k, 4 copies | plain Workers | 24.3 | 24.3 | −0.1 % | ±3.0 % |  |
| sort-objects-2k, 1 copy | Isoloop, a worker each | 1,246 | 1,245 | −0.1 % | ±3.0 % | 100 % → 100 % |
| sort-objects-2k, 1 copy | main thread | 1,245 | 1,245 | +0.0 % | ±3.0 % |  |
| sort-objects-2k, 1 copy | plain Workers | 1,249 | 1,246 | −0.2 % | ±3.0 % |  |
| sort-objects-2k, 4 copies | Isoloop balancer | 4,913 | 4,901 | −0.3 % | ±3.0 % | 99 % → 98 % |
| sort-objects-2k, 4 copies | Isoloop, one shared worker | 1,344 | 1,336 | −0.6 % | ±3.0 % | 27 % → 27 % |
| sort-objects-2k, 4 copies | Isoloop, a worker each | 5,010 | 4,999 | −0.2 % | ±3.0 % | 101 % → 100 % |
| sort-objects-2k, 4 copies | main thread | 1,346 | 1,334 | −0.8 % | ±3.0 % |  |
| sort-objects-2k, 4 copies | plain Workers | 4,974 | 4,983 | +0.2 % | ±3.0 % |  |
| sort-typed-1m, 1 copy | Isoloop, a worker each | 4.7 | 4.6 | −0.4 % | ±3.0 % | 100 % → 100 % |
| sort-typed-1m, 1 copy | main thread | 4.7 | 4.6 | −0.7 % | ±3.0 % |  |
| sort-typed-1m, 1 copy | plain Workers | 4.7 | 4.6 | −0.7 % | ±3.0 % |  |
| sort-typed-1m, 4 copies | Isoloop balancer | 18.5 | 18.6 | +0.4 % | ±3.0 % | 100 % → 100 % |
| sort-typed-1m, 4 copies | Isoloop, one shared worker | 4.7 | 4.7 | +0.0 % | ±3.0 % | 25 % → 25 % |
| sort-typed-1m, 4 copies | Isoloop, a worker each | 18.5 | 18.5 | +0.3 % | ±3.0 % | 100 % → 100 % |
| sort-typed-1m, 4 copies | main thread | 4.7 | 4.7 | −0.4 % | ±3.0 % |  |
| sort-typed-1m, 4 copies | plain Workers | 18.5 | 18.5 | +0.3 % | ±3.0 % |  |
| structured-clone-5mb, 1 copy | Isoloop, a worker each | 6.4 | 6.3 | −0.5 % | ±3.0 % | 87 % → 88 % |
| structured-clone-5mb, 1 copy | main thread | 7.3 | 7.2 | −0.5 % | ±3.0 % |  |
| structured-clone-5mb, 1 copy | plain Workers | 7.3 | 7.2 | −1.1 % | ±3.0 % |  |
| structured-clone-5mb, 4 copies | Isoloop balancer | 20.5 | 20.5 | +0.2 % | ±3.0 % | 81 % → 82 % |
| structured-clone-5mb, 4 copies | Isoloop, one shared worker | 6.7 | 6.7 | −0.2 % | ±3.0 % | 27 % → 27 % |
| structured-clone-5mb, 4 copies | Isoloop, a worker each | 20.5 | 20.5 | +0.2 % | ±3.0 % | 81 % → 82 % |
| structured-clone-5mb, 4 copies | main thread | 7.7 | 7.7 | −0.2 % | ±3.0 % |  |
| structured-clone-5mb, 4 copies | plain Workers | 25.1 | 25.1 | −0.4 % | ±3.0 % |  |
