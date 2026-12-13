import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { VanEck, standardStops, vanEckFrom, vanEckNaive } from '../src/vaneck.ts';

const N = 200000;
const ref = vanEckNaive(N);

function bfile(id: string): [number, number][] {
  const txt = readFileSync(new URL(`../ref/b${id}.txt`, import.meta.url), 'utf8');
  return txt
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => l.trim().split(/\s+/).map(Number) as [number, number]);
}

function run(dense: number, hashBits: number, extra = {}) {
  const V = new VanEck({ maxN: N, dense, hashBits, keepTerms: N, ...extra });
  V.advance(N);
  return V;
}

describe('engine', () => {
  it('starts 0, 0, 1, 0, 2, 0, 2, 2, 1, 6, 0, 5', () => {
    const V = new VanEck({ maxN: 100, keepTerms: 100 });
    V.advance(12);
    expect([...V.terms!.slice(1, 13)]).toEqual([0, 0, 1, 0, 2, 0, 2, 2, 1, 6, 0, 5]);
  });

  it.each([
    [1 << 20, 20],
    [100, 17],
    [2, 16],
    [4096, 18],
  ])('dense %i + hash 2^%i matches a Map', (dense, k) => {
    const V = run(dense, k);
    expect([...V.terms!.slice(1)]).toEqual(ref.slice(1));
    expect(V.overflow.size).toBe(0);
  });

  it('a tiny hash spills into the overflow map and stays exact', () => {
    const V = run(16, 10);
    expect(V.overflow.size).toBeGreaterThan(0);
    expect([...V.terms!.slice(1)]).toEqual(ref.slice(1));
  });

  it('peek returns the last position of every value', () => {
    const V = run(64, 18);
    const lastPos = new Map<number, number>();
    for (let i = 1; i <= N; i++) lastPos.set(ref[i], i);
    for (const v of [0, 1, 5, 63, 64, 65, 1000, 54321, 150000, 199999]) {
      expect(V.peek(v)).toBe(lastPos.get(v) ?? 0);
    }
  });

  it('runTo gives the same checkpoints in one go and in slices', () => {
    const stops = standardStops(N);
    const A = new VanEck({ maxN: N, dense: 256, hashBits: 18 });
    const a = A.runTo(N, stops);
    const B = new VanEck({ maxN: N, dense: 256, hashBits: 18 });
    const b = [];
    for (let e = 777; ; e = Math.min(N, e + 7777)) {
      b.push(...B.runTo(e, stops));
      if (e === N) break;
    }
    const strip = (c: { ms: number }[]) => c.map(({ ms: _, ...r }) => r);
    expect(strip(b)).toEqual(strip(a));
    expect(a.length).toBe(stops.filter((s) => s > 1).length);
  });

  it('refuses positions beyond 32 bits and hashes without offset room', () => {
    expect(() => new VanEck({ maxN: 2 ** 32 })).toThrow();
    expect(() => new VanEck({ maxN: 2 ** 31, hashBits: 10 })).toThrow();
  });
});

describe('statistics against a direct scan', () => {
  const V = run(1 << 12, 18, { firstMax: 4096, twiceMax: 512, zeroPairMax: 40, pairMax: 64 });

  it('zeros, max, mex', () => {
    const c = V.checkpoint();
    const seen = new Set(ref.slice(1));
    let mex = 0;
    while (seen.has(mex)) mex++;
    expect(c.zeros).toBe(ref.slice(1).filter((x) => x === 0).length);
    expect(c.max).toBe(ref.slice(1).reduce((x, y) => Math.max(x, y), 0));
    expect(c.mex).toBe(mex);
  });

  it('records, first occurrences, gap records', () => {
    const recs: [number, number][] = [[1, 0]];
    const first = new Map<number, number>();
    const gaps: [number, number, number][] = [];
    let m = 0;
    let lz = 1;
    let z = 1;
    let mg = 0;
    for (let i = 1; i <= N; i++) {
      if (!first.has(ref[i])) first.set(ref[i], i);
      if (ref[i] > m) {
        m = ref[i];
        recs.push([i, m]);
      }
      if (i > 1 && ref[i] === 0) {
        z++;
        if (i - lz > mg) {
          mg = i - lz;
          gaps.push([mg, i, z]);
        }
        lz = i;
      }
    }
    expect(V.records).toEqual(recs);
    expect(V.gapRecords).toEqual(gaps);
    for (let v = 0; v < 4096; v++) {
      // a value seen only as the very last term has not been "closed" yet
      if (first.get(v) === N) continue;
      expect(V.first[v]).toBe(first.get(v) ?? 0);
    }
  });

  it('doubles (n, n), pairs (0, y) and pair coverage', () => {
    for (let v = 0; v < 512; v++) {
      let at = 0;
      for (let i = 2; i <= N; i++) if (ref[i] === v && ref[i - 1] === v) { at = i; break; }
      expect(V.twice[v]).toBe(at);
    }
    for (let y = 0; y < 40; y++) {
      let at = 0;
      for (let i = 1; i < N; i++) if (ref[i] === 0 && ref[i + 1] === y) { at = i; break; }
      expect(V.zeroPair[y]).toBe(at);
    }
    const cover = new Uint8Array(64 * 64);
    for (let i = 1; i < N; i++) if (ref[i] < 64 && ref[i + 1] < 64) cover[ref[i] * 64 + ref[i + 1]] = 1;
    expect([...V.pairs]).toEqual([...cover]);
  });
});

describe('known facts', () => {
  it('a(n) + a(n+1) < n (Jan Ritsema van Eck)', () => {
    for (let n = 1; n < N; n++) expect(ref[n] + ref[n + 1] < n || n === 1).toBe(true);
  });

  it('i - a(i) is distinct over all i with a(i) > 0', () => {
    const seen = new Set<number>();
    for (let i = 1; i <= N; i++) {
      if (ref[i] === 0) continue;
      expect(seen.has(i - ref[i])).toBe(false);
      seen.add(i - ref[i]);
    }
  });

  it('pair (x, x+1) occurs only as (0, 1), and (1, 1) never', () => {
    for (let i = 1; i < N; i++) {
      if (ref[i + 1] === ref[i] + 1) expect(ref[i]).toBe(0);
      expect(ref[i] === 1 && ref[i + 1] === 1).toBe(false);
    }
  });

  it('matches the OEIS b-file of A181391 (n <= 100000)', () => {
    for (const [n, v] of bfile('181391')) expect(ref[n]).toBe(v);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('the variant starting with %i matches its OEIS b-file', (s) => {
    const rows = bfile(String(171910 + s));
    const a = vanEckFrom(s, rows[rows.length - 1][0]);
    for (const [n, v] of rows) expect(a[n]).toBe(v);
  });

  it('standard stops are sorted, unique and end at N', () => {
    const s = standardStops(4294967295);
    expect(s[s.length - 1]).toBe(4294967295);
    expect(new Set(s).size).toBe(s.length);
    expect([...s].sort((a, b) => a - b)).toEqual(s);
    expect(s).toContain(2 ** 31);
    expect(s).toContain(2e9);
  });
});
