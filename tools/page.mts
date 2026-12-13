// Slice runs/census.json + runs/verify.json into the small runs/page.json the page imports.
// Usage: node tools/page.mts
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const C = JSON.parse(readFileSync(`${root}runs/census.json`, 'utf8'));
const Vf = JSON.parse(readFileSync(`${root}runs/verify.json`, 'utf8'));
const fmt = (x: number) => x.toLocaleString('en-US');

const checkpoints = C.checkpoints.map(({ n, term, zeros, max, mex }: Record<string, number>) => ({ n, term, zeros, max, mex }));
const isDec = (n: number) => {
  const e = Math.floor(Math.log10(n) + 1e-12);
  return [1, 2, 5].includes(Math.round(n / 10 ** e)) && Math.round(n / 10 ** e) * 10 ** e === n;
};
const dec = checkpoints.filter((c: { n: number }) => c.n >= 1000 && isDec(c.n));
const gapWindows: [number, number, number][] = [];
for (let i = 1; i < dec.length; i++) {
  const a = dec[i - 1];
  const b = dec[i];
  gapWindows.push([a.n, b.n, (b.n - a.n) / (b.zeros - a.zeros)]);
}
// mean gap per full decade
const byN = new Map<number, { zeros: number }>(checkpoints.map((c: { n: number; zeros: number }) => [c.n, c]));
const decades: { from: number; to: number; gap: number; log10mid: number }[] = [];
for (let k = 3; 10 ** (k + 1) <= C.N; k++) {
  const a = byN.get(10 ** k)!;
  const b = byN.get(10 ** (k + 1))!;
  decades.push({ from: 10 ** k, to: 10 ** (k + 1), gap: (9 * 10 ** k) / (b.zeros - a.zeros), log10mid: k + 0.5 });
}

const fin = C.final;
const late = C.records.filter((r: [number, number]) => r[0] >= 1e8);
const ratios = late.map((r: [number, number]) => r[1] / r[0]);
const best = late[ratios.indexOf(Math.max(...ratios))];
const worst = Math.min(...ratios);
const lastDec = decades[decades.length - 1];
const incs = decades.slice(1).map((d, i) => d.gap - decades[i].gap);
const overall = [1e6, 1e7, 1e8, 1e9].filter((n) => byN.has(n)).map((n) => n / byN.get(n)!.zeros);
const rok = !C.missingSmallY?.[5]?.includes(268) ? 'seen' : 'missing';

const checks = [
  {
    claim: 'lim sup a(n)/n = 1 (conjecture i)',
    source: 'Applegate & Sloane 2010; Sloane 2014',
    status: 'note',
    detail: `${late.length} new records after n = 10^8, each between ${worst.toFixed(4)}·n and ${(best[1] / best[0]).toFixed(4)}·n (best a(${fmt(best[0])}) = ${fmt(best[1])}). Consistent, not a proof.`,
  },
  {
    claim: 'gaps between 0s are about log10 n (conjecture ii)',
    source: 'Sloane 2014',
    status: 'note',
    detail: `mean gap per decade: ${decades.map((d) => d.gap.toFixed(2)).join(', ')} for 10^3..10^${Math.log10(lastDec.to)}; it grows by ${incs.slice(-3).map((x) => x.toFixed(2)).join(', ')} per decade, less than the 1 per decade of log10 n.`,
  },
  {
    claim: 'every number eventually appears (conjecture iii)',
    source: 'Sloane 2014',
    status: 'note',
    detail: `smallest missing value at n = ${fmt(C.N)} is ${fmt(fin.mex)}; ${fmt(C.missingBelow1e7)} values below 10^7 still missing. It keeps climbing.`,
  },
  {
    claim: 'infinitely many 0s (theorem)',
    source: 'J. Ritsema van Eck 2010',
    status: 'ok',
    detail: `${fmt(fin.zeros)} zeros up to ${fmt(C.N)}; the longest wait between two 0s was ${C.gapRecords.at(-1)[0]} terms.`,
  },
  {
    claim: 'a(n) + a(n+1) < n; n − a(n) distinct over a(n) > 0; (x, x+1) only as (0, 1); (1, 1) never',
    source: 'Ritsema van Eck, Rokicki (A181391)',
    status: 'ok',
    detail: 'all hold for n ≤ 2·10^5 (unit tests); they are theorems, the tests guard the engine.',
  },
  {
    claim: 'smallest pair (x, y) not seen by 3.18·10^11 is (268, 5)',
    source: 'Rokicki 2019 (A181391)',
    status: rok === 'missing' ? 'ok' : 'ng',
    detail: `(268, 5) is ${rok} by n = ${fmt(C.N)} (it must be missing if the claim holds). With 1 ≤ x < ${C.pairMax}, 0 ≤ y < ${C.pairMax} (impossible pairs excluded) we still miss ${fmt(C.missingPairs)} pairs; with y = 4 or 5 the first missing x are ${C.missingSmallY[4].slice(0, 3).join(', ')} and ${C.missingSmallY[5].slice(0, 3).join(', ')}.`,
  },
  {
    claim: 'smallest missing value 645,315,850 at 3.18·10^11 and 1,732,029,957 at 10^12; 90,689,534,032 zeros at 10^12',
    source: 'Rokicki 2019; Chaffin 2019',
    status: 'note',
    detail: `beyond our ${fmt(C.N)} terms (mex values shown on the chart for scale). But the overall mean gap n/zeros grows ${overall.map((x) => x.toFixed(3)).join(' → ')} at 10^6..10^9, i.e. +${overall.slice(1).map((x, i) => (x - overall[i]).toFixed(2)).join(', +')} per decade. Chaffin's count gives 10^12 / 90,689,534,032 = 11.03 at 10^12: +0.59 per decade over the next three, so the increments keep shrinking slowly. Consistent.`,
  },
];

const out = {
  N: C.N,
  seconds: C.seconds,
  mb: C.bytes / 2 ** 20,
  dense: C.dense,
  hashSlots: C.hashSlots,
  maxProbe: fin.maxProbe,
  hashed: fin.hashed,
  checkpoints,
  gapWindows,
  decades,
  oeis: Vf.rows.map(({ id, what, checked, matched, skipped, note }: Record<string, unknown>) => ({ id, what, checked, matched, skipped, note })),
  oeisChecked: Vf.checked,
  extensions: Vf.extensions,
  checks,
  maxGap: C.gapRecords.at(-1),
  missingBelow1e7: C.missingBelow1e7,
  missingPairs: C.missingPairs,
  pairMax: C.pairMax,
};
writeFileSync(`${root}runs/page.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(checks, null, 1));
console.log(decades);

// b-file style extensions (every entry is final: certain from the run to N)
const e1 = Vf.extensions.A171862;
writeFileSync(`${root}runs/b171862-ext.txt`, C.first.slice(0, e1.to + 1).map((p: number, n: number) => `${n} ${p}`).join('\n') + '\n');
const e2 = Vf.extensions.A308782;
writeFileSync(`${root}runs/b308782-ext.txt`, C.twice.slice(0, e2.to + 1).map((p: number, n: number) => `${n} ${p}`).join('\n') + '\n');
