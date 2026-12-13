# Van Eck's sequence, streamed to 10^9

**0, 0, 1, 0, 2, 0, 2, 2, 1, 6, 0, 5, 0, 2, 6, 5, 4, 0, …** (OEIS A181391). Look at the last term. If it appeared
before, the next term is how many steps back that was. If it is new, the next term is 0. It is proved that 0 comes
back forever. Three things are still open (Sloane, 2014): whether every number eventually appears, whether
lim sup a(n)/n = 1, and whether the 0s are about log₁₀ n apart.

This repo streams the sequence to **10^9 terms in 151 s on one Node thread with 896 MB of tables**, and to **10^8
in about 5 s in the browser**. Then it rechecks **34 OEIS b-files (224,249 values)** and the published claims that
fall in that range.

![screenshot](assets/screenshot.png)

Demo: https://sen.ltd/portfolio/van-eck-sequence/

## Results

- **All 34 OEIS b-files match** in the range we reach: the sequence itself, its eight variants with other starting
  values, the positions of 0 … 6, gaps between 0s, first appearances, records, record gaps, first (0, n) and (n, n)
  pairs, first n-digit and n-bit values. No errors found.
- **Two b-files extended** (`runs/b171862-ext.txt`, `runs/b308782-ext.txt`, every entry final):
  - A171862 (first position of n) from n ≤ 10,000 to **n ≤ 99,999**. Every n below 3,288,774 has appeared by 10^9.
  - A308782 (first time n appears twice in a row) from n ≤ 999 to **n ≤ 1,504**. 1,505 has not done it by 10^9.
- At 10^9: **107,994,997 zeros** (= distinct values), largest term 990,503,683, smallest value never seen
  **3,288,774**, and 28,678 values below 10^7 still missing.

| n | zeros | max | smallest missing | mean gap n/zeros |
|---|---|---|---|---|
| 10^3 | 198 | 705 | 53 | 5.051 |
| 10^4 | 1,703 | 9,344 | 251 | 5.872 |
| 10^5 | 15,099 | 96,595 | 1,594 | 6.623 |
| 10^6 | 136,529 | 950,219 | 8,756 | 7.324 |
| 10^7 | 1,250,523 | 9,819,448 | 53,791 | 7.997 |
| 10^8 | 11,576,061 | 98,666,316 | 295,927 | 8.639 |
| 10^9 | 107,994,997 | 990,503,683 | 3,288,774 | 9.260 |

What the numbers say about the three conjectures (consistent with them, proving nothing):

- **lim sup a(n)/n = 1.** The 1,279 new records after 10^8 all lie between 0.9815·n and 0.9951·n.
- **Gaps between 0s ≈ log₁₀ n.** The mean gap inside each decade is 5.98, 6.72, 7.41, 8.08, 8.72, 9.33
  (10^3 … 10^9). It grows by 0.67, 0.64, 0.62 per decade, not by 1. So it starts above log₁₀ n and the two are
  closing in. Chaffin's 90,689,534,032 zeros at 10^12 give an overall mean of 11.03, which continues this trend
  (+0.59 per decade from our 9.26 at 10^9).
- **Every number appears.** The smallest missing value grew like n^0.86 from 10^6 to 10^9.

Pairs: Kozma conjectured that every pair (x, y) appears as neighbours except (1, 1) and (x, x+1) with x > 0.
With x, y < 1024 we still miss 38,048 pairs at 10^9; the rare ones have a small second term (with y = 5, the first
missing x are 92, 98, 117). Rokicki reported (268, 5) as the smallest pair still missing at 3.18·10^11, so it must
be missing here too: it is.

## How it works

The only state is "the last position of each value seen so far". Values are below n, but only about one term in
nine is a new value, so a flat array of size N wastes most of its memory:

| approach | 10^8 | 10^9 |
|---|---|---|
| `Map<number, number>` | 25 s | dies at n ≈ 1.467·10^8: a JS `Map` holds at most 2^24 entries |
| `Uint32Array(N)` | 3.3 s, 381 MB | 305 s, 3.8 GB (on this machine the OS started compressing it) |
| dense + packed hash (this repo) | 18 s (mostly first touches of the 768 MB hash) | **151 s, 896 MB** |

Timings are from a Mac shared with a VM and other jobs (load 10+), so treat them as rough. The table is split in two:

- **dense part**: values below 2^25 live in a `Uint32Array` indexed by the value. Small values are almost all
  present and are hit constantly.
- **sparse part**: larger values live in an open-addressing hash with linear probing, **6 bytes per slot**, in the
  style of Ben Chaffin's C program for 10^12 terms. The home slot is `(v mod 2^k) · C mod 2^k` (C odd, so it is a
  bijection), which means the slot index already pins down the low k bits of the value. A slot stores the position
  (`Uint32Array`) and 16 bits of metadata: the value's high bits and how far the slot is from its home. A lookup
  compares those two fields; the value is never decoded. Nothing is ever deleted, so a lookup stops at the first
  empty slot. An insertion that runs out of offset bits would go to a small `Map` (it never happened: the longest
  probe at 10^9 was 59 steps, load 0.58).

The hot loop is "get the old position, store the new one, emit the difference" plus a few counters. Positions are
32-bit, so the engine stops at 2^32 − 1. On this machine (shared with a VM) a 2^32 run needed a 3.2 GB hash and
thrashed, so the published run stops at 10^9.

The browser uses the same engine with a 2^20 dense table and a 2^24-slot hash (100 MB at 10^8) in a Web Worker, and
checks its result against the Node checkpoints.

## Run it

```sh
npm install
npm test               # 25 tests: engine vs a Map, overflow path, statistics vs direct scans, OEIS b-files
npm run dev            # the page
node tools/census.mts  # 10^9 terms, ~3-5 min, writes runs/census.json
node tools/verify.mts  # rechecks ref/*.txt, writes runs/verify.json
node tools/page.mts    # writes runs/page.json and the extended b-files
```

`ref/` holds the OEIS b-files used. `tools/census.mts [N] [log2 dense] [log2 slots]` takes other sizes (N < 2^32).

## Sources

- OEIS A181391 and its cross-references: A171862–A171868, A171887–A171889, A171896–A171897, A171911–A171918,
  A171951–A171956, A171958, A263652, A308721, A308782, A358168, A358258, A358259.
- B. Chaffin, *Van Eck's sequence*, https://benchaffin.com/vaneck/vaneck.html (2019).
- T. Rokicki, comment in A181391 (2019). N. J. A. Sloane, "The OEIS: The Major Problems", 2014.
- B. Haran and N. J. A. Sloane, *Don't Know (the Van Eck Sequence)*, Numberphile (2019).

## License

MIT © 2026 SEN LLC

<!-- sen-publish:links -->
## Links

- 🌐 Demo: https://sen.ltd/portfolio/van-eck-sequence/
- 📝 記事: https://qiita.com/sen-ltd/items/f1c87cc8f0e49db86da9
<!-- /sen-publish:links -->
