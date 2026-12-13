// Recheck the OEIS b-files in ref/ against a direct run (small ones) and
// runs/census.json (the ones that need 10^9 terms). Writes runs/verify.json.
// Usage: node tools/verify.mts
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { VanEck, vanEckFrom } from '../src/vaneck.ts';

const root = new URL('..', import.meta.url).pathname;
const census = JSON.parse(readFileSync(`${root}runs/census.json`, 'utf8'));
const N: number = census.N;

function bfile(id: number): [number, number][] {
  const txt = readFileSync(`${root}ref/b${id}.txt`, 'utf8');
  return txt
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
}

interface Row {
  id: string;
  what: string;
  checked: number;
  matched: number;
  skipped?: number;
  note?: string;
  mismatches?: unknown[];
}
const rows: Row[] = [];
function check(id: number, what: string, got: (n: number) => number | undefined, note?: string) {
  let checked = 0;
  let matched = 0;
  let skipped = 0;
  const mismatches: unknown[] = [];
  for (const [n, v] of bfile(id)) {
    const g = got(n);
    if (g === undefined) {
      skipped++;
      continue;
    }
    checked++;
    if (g === v) matched++;
    else if (mismatches.length < 10) mismatches.push({ n, oeis: v, ours: g });
  }
  const row: Row = { id: `A${id}`, what, checked, matched };
  if (skipped) row.skipped = skipped;
  if (note) row.note = note;
  if (mismatches.length) row.mismatches = mismatches;
  rows.push(row);
  console.log(`A${id} ${what}: ${matched}/${checked}${skipped ? ` (${skipped} beyond reach)` : ''}${mismatches.length ? ' MISMATCH ' + JSON.stringify(mismatches) : ''}`);
}

// ---------- direct run: 2·10^5 terms is enough for every small b-file
const NS = 200000;
const V = new VanEck({ maxN: NS, keepTerms: NS });
V.advance(NS);
const a = V.terms!;
const zeroPos: number[] = [];
for (let i = 1; i <= NS; i++) if (a[i] === 0) zeroPos.push(i);
const posOf = (k: number) => {
  const p: number[] = [];
  for (let i = 1; i <= NS; i++) if (a[i] === k) p.push(i);
  return p;
};
const inRange = (x: number | undefined) => (x === undefined ? undefined : x);

check(181391, 'a(n)', (n) => (n <= NS ? a[n] : undefined));
for (let s = 1; s <= 8; s++) {
  const rowsS = bfile(171910 + s);
  const b = vanEckFrom(s, rowsS[rowsS.length - 1][0]);
  check(171910 + s, `a(n) started at a(1) = ${s}`, (n) => b[n]);
}
check(171865, 'positions of 0', (n) => inRange(zeroPos[n - 1]));
for (let k = 1; k <= 6; k++) {
  const p = posOf(k);
  check(171950 + k, `positions of ${k}`, (n) => (p[n - 1] !== undefined && p[n - 1] < NS ? p[n - 1] : undefined));
}
check(171868, 'gaps between consecutive 0s', (n) => (zeroPos[n] !== undefined ? zeroPos[n] - zeroPos[n - 1] : undefined));
check(171889, 'term after the n-th 0', (n) => (zeroPos[n - 1] !== undefined && zeroPos[n - 1] < NS ? a[zeroPos[n - 1] + 1] : undefined));
{
  const z = new Uint32Array(NS + 1);
  for (let i = 1; i <= NS; i++) z[i] = z[i - 1] + (a[i] === 0 ? 1 : 0);
  check(171896, 'number of 0s among a(1..n)', (n) => (n <= NS ? z[n] : undefined));
}
{
  const seen = new Set<number>();
  const order: number[] = [];
  const newAt: number[] = [];
  for (let i = 1; i <= NS; i++) {
    if (!seen.has(a[i])) {
      seen.add(a[i]);
      order.push(a[i]);
      newAt.push(i);
    }
  }
  check(171897, 'values in order of first appearance', (n) => order[n - 1]);
  check(263652, 'positions where a new value first appears', (n) => newAt[n - 1]);
}
check(171958, 'first differences', (n) => (n < NS ? a[n + 1] - a[n] : undefined));

// ---------- census (N terms)
const first: number[] = census.first;
const mex: number = census.final.mex;
check(171862, 'first position of n', (n) => (n < first.length && n < mex ? first[n] : undefined));
const slow: [number, number][] = census.slowRecords;
check(171863, 'values that take a record time to appear', (n) => slow[n - 1]?.[0]);
check(171864, '... and where they appear', (n) => slow[n - 1]?.[1]);
const recs: [number, number][] = census.records;
check(171866, 'records of a(n): values', (n) => recs[n - 1]?.[1]);
check(171867, 'records of a(n): positions', (n) => recs[n - 1]?.[0]);
const gr: [number, number, number][] = census.gapRecords;
check(171887, 'record gaps between 0s: index in A171868', (n) => (gr[n - 1] ? gr[n - 1][2] - 1 : undefined));
check(171888, 'record gaps between 0s: values', (n) => gr[n - 1]?.[0]);
const zp: number[] = census.zeroPair;
check(308721, 'first (0, n) pair (0-based index)', (n) => (zp[n] ? zp[n] - 1 : undefined));
const tw: number[] = census.twice;
check(308782, 'first (n, n) pair, index of the second n', (n) => (tw[n] ? tw[n] : n === 1 ? 0 : undefined), 'n = 1 can never repeat (proved); unknown entries are skipped');
const firstAtLeast = (x: number) => recs.find((r) => r[1] >= x);
check(358168, 'first n-digit value', (n) => {
  if (n === 1) return 0;
  const r = firstAtLeast(10 ** (n - 1));
  return r && r[1] < 10 ** n ? r[1] : undefined;
});
check(358258, 'first n-bit value', (n) => {
  if (n === 1) return 0;
  const r = firstAtLeast(2 ** (n - 1));
  return r && r[1] < 2 ** n ? r[1] : undefined;
});
check(358259, '... and its position', (n) => {
  if (n === 1) return 1;
  const r = firstAtLeast(2 ** (n - 1));
  return r && r[1] < 2 ** n ? r[0] : undefined;
});

// ---------- extensions beyond the b-files (certain up to N)
const ext: Record<string, { from: number; to: number; note: string }> = {};
{
  const last = bfile(171862).at(-1)![0];
  ext.A171862 = { from: last + 1, to: Math.min(mex, first.length) - 1, note: 'every n below the smallest missing value has a known first position' };
  const lastT = bfile(308782).at(-1)![0];
  let t = lastT + 1;
  while (t < tw.length && tw[t]) t++;
  ext.A308782 = { from: lastT + 1, to: t - 1, note: `${tw.filter((x: number) => x).length} of n < ${tw.length} seen; n = ${t} first unseen` };
}
const files = readdirSync(`${root}ref`).filter((f) => f.endsWith('.txt'));
const out = {
  N,
  smallRun: NS,
  files: files.length,
  rows,
  allMatch: rows.every((r) => r.matched === r.checked),
  checked: rows.reduce((s, r) => s + r.checked, 0),
  extensions: ext,
  date: new Date().toISOString(),
};
writeFileSync(`${root}runs/verify.json`, JSON.stringify(out, null, 1));
console.log(`${out.checked} values in ${rows.length} sequences, all match: ${out.allMatch}`);
console.log(JSON.stringify(ext));
