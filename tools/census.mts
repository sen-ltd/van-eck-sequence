// Stream Van Eck's sequence to N (default 10^9; positions are 32-bit, so N < 2^32)
// and write runs/census.json: checkpoints (zeros, max, smallest missing value),
// records of a(n), records of the gap between zeros, first occurrences,
// first "n n" doubles (A308782), first "0 y" pairs (A308721) and the coverage
// of pairs (x, y) with x, y < 1024 (Kozma's conjecture).
// Usage: node tools/census.mts [N] [log2 dense] [log2 hash slots]
import { mkdirSync, writeFileSync } from 'node:fs';
import { VanEck, standardStops } from '../src/vaneck.ts';

const root = new URL('..', import.meta.url).pathname;
const N = Number(process.argv[2] ?? 1e9);
const dBits = Number(process.argv[3] ?? 25);
const kBits = Number(process.argv[4] ?? 27);
mkdirSync(`${root}runs`, { recursive: true });

const V = new VanEck({
  maxN: N,
  dense: 2 ** dBits,
  hashBits: kBits,
  firstMax: 2 ** 22,
  twiceMax: 2 ** 16,
  zeroPairMax: 64,
  pairMax: 1024,
});
const stops = standardStops(N);
const checkpoints = [];
const t0 = performance.now();
for (let s = 0; V.n < N; ) {
  const end = Math.min(N, V.n + 1e8);
  for (const c of V.runTo(end, stops)) checkpoints.push(c);
  if (++s % 5 === 0 || V.n === N) {
    const el = (performance.now() - t0) / 1000;
    console.log(`n=${V.n} zeros=${V.zeros} max=${V.max} hashed=${V.hashed} probe=${V.maxProbe} ovf=${V.overflow.size} t=${el.toFixed(0)}s`);
  }
}
const seconds = (performance.now() - t0) / 1000;
const final = V.checkpoint();

// first occurrences (A171862) for v < mex are all known; keep v < 10^5 in full
const FIRST_KEEP = Math.min(100000, V.firstMax);
const first: number[] = [];
for (let v = 0; v < FIRST_KEEP; v++) first.push(V.first[v]);
// values that take a record number of steps to appear (A171863 / A171864), v < mex
const slowRecords: [number, number][] = [];
let best = -1;
for (let v = 0; v < Math.min(final.mex, V.firstMax); v++) {
  if (V.first[v] > best) {
    best = V.first[v];
    slowRecords.push([v, best]);
  }
}
// missing values below 10^7 (count) and the first 50 of them
let missingBelow = 0;
const missingFirst: number[] = [];
const LIM = Math.min(1e7, V.D);
for (let v = 0; v < LIM; v++) {
  if (V.last[v] === 0 && v !== V.cur && v !== 0) {
    missingBelow++;
    if (missingFirst.length < 50) missingFirst.push(v);
  }
}
// pair coverage: (1,1) and (x, x+1) for x > 0 are impossible, (0, y) is its own story
const P = V.pairMax;
let missingPairs = 0;
const missingPairList: [number, number][] = [];
for (let s = 0; s <= 2 * (P - 1); s++) {
  for (let x = Math.max(0, s - (P - 1)); x <= Math.min(s, P - 1); x++) {
    const y = s - x;
    if (x === 0 || (x === 1 && y === 1) || (x > 0 && y === x + 1)) continue;
    if (!V.pairs[x * P + y]) {
      missingPairs++;
      if (missingPairList.length < 200) missingPairList.push([x, y]);
    }
  }
}
// pairs whose second term is small are the last to appear: list them all for y <= 8
const missingSmallY: Record<number, number[]> = {};
for (let y = 1; y <= 8; y++) {
  missingSmallY[y] = [];
  for (let x = 1; x < P; x++) {
    if ((x === 1 && y === 1) || y === x + 1) continue;
    if (!V.pairs[x * P + y]) missingSmallY[y].push(x);
  }
}
const zeroPairsMissing: number[] = [];
for (let y = 0; y < P; y++) if (!V.pairs[y]) zeroPairsMissing.push(y);

const out = {
  N,
  dense: V.D,
  hashSlots: V.S,
  bytes: V.last.byteLength + V.lo.byteLength + V.meta.byteLength,
  seconds,
  final,
  checkpoints,
  records: V.records,
  gapRecords: V.gapRecords,
  gapHist: [...V.gapHist],
  first,
  slowRecords,
  missingBelow1e7: missingBelow,
  missingFirst,
  twice: [...V.twice],
  zeroPair: [...V.zeroPair],
  pairMax: P,
  missingPairs,
  missingPairList,
  zeroPairsMissing,
  missingSmallY,
  node: process.version,
  date: new Date().toISOString(),
};
writeFileSync(`${root}runs/census.json`, JSON.stringify(out));
console.log(`done N=${N} in ${seconds.toFixed(0)} s; mex=${final.mex} records=${V.records.length} missingPairs=${missingPairs}`);
