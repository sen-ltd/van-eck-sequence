// Van Eck's sequence (OEIS A181391), streamed.
//
//   a(1) = 0;  a(n+1) = n - m  where m < n is the last earlier position with a(m) = a(n),
//              a(n+1) = 0      if a(n) has not appeared before.
//
// The only state is "the last position of every value seen so far". Values are
// below n but most of them never appear (about one term in ten is new), so a
// flat table of size N wastes most of its memory. We split it in two:
//
//  * dense part: values v < D live in a Float64Array indexed by v (small values
//    are almost all present and are hit constantly);
//  * sparse part: values v >= D live in an open-addressing hash with linear
//    probing, packed into 6 bytes per slot in the style of Ben Chaffin's
//    C program: the slot index already encodes the low k bits of (a bijective
//    scramble of) the value, so a slot only stores the high bits of the value,
//    how far it sits from its home slot, and the position.
//
//      lo   : Uint32Array  position (0 = empty slot; positions start at 1)
//      meta : Uint16Array  [ value high bits (VB) | offset from the home slot (OB) ]
//
//    Positions are kept in 32 bits, so a run stops at n = 2^32 - 1.
//
//    The value is never decoded; a lookup compares (high bits, offset) per slot.
//    Nothing is ever deleted, so a lookup may stop at the first empty slot.
//    An insertion that finds no empty slot within the offset range goes to a
//    small Map (never happened in our runs but it keeps the structure exact).

export interface VanEckOptions {
  /** largest n that will be reached (sizes the bit fields) */
  maxN: number;
  /** dense table size: values below this are stored directly */
  dense?: number;
  /** log2 of the number of hash slots */
  hashBits?: number;
  /** first occurrences are kept for values below this (<= dense) */
  firstMax?: number;
  /** "n twice in succession" (A308782) is tracked for n below this */
  twiceMax?: number;
  /** "pair (0, y)" (A308721) is tracked for y below this */
  zeroPairMax?: number;
  /** coverage of pairs (x, y), x, y < pairMax (Kozma's conjecture) */
  pairMax?: number;
  /** keep the terms themselves up to this n (for plots / tests) */
  keepTerms?: number;
}

export interface Checkpoint {
  n: number;
  /** a(n) */
  term: number;
  /** number of i <= n with a(i) = 0 */
  zeros: number;
  /** max a(i), i <= n */
  max: number;
  /** smallest value not among a(1..n) */
  mex: number;
  /** values stored in the hash part / overflow map */
  hashed: number;
  overflow: number;
  /** longest probe sequence so far */
  maxProbe: number;
  ms: number;
}

const C = 0x9e3779b1 | 0; // odd: v -> v*C mod 2^k is a bijection on k-bit values

function bitsFor(x: number): number {
  let b = 0;
  while (2 ** b <= x) b++;
  return b;
}

export class VanEck {
  /** number of terms produced so far */
  n = 1;
  /** a(n) */
  cur = 0;
  zeros = 1;
  max = 0;
  mexPtr = 1; // a(1) = 0 is present
  hashed = 0;
  maxProbe = 0;
  readonly D: number;
  readonly k: number;
  readonly S: number;
  readonly VB: number;
  readonly OB: number;
  readonly OMAX: number;
  readonly last: Uint32Array;
  readonly lo: Uint32Array;
  readonly meta: Uint16Array;
  readonly overflow = new Map<number, number>();
  readonly firstMax: number;
  readonly first: Float64Array;
  readonly twiceMax: number;
  readonly twice: Float64Array;
  readonly zeroPairMax: number;
  readonly zeroPair: Float64Array;
  readonly pairMax: number;
  readonly pairs: Uint8Array;
  /** [position, value] each time a(n) exceeds every earlier term */
  readonly records: [number, number][] = [[1, 0]];
  /** record gaps between consecutive zeros: [gap, position of the later zero, its index among the zeros] */
  readonly gapRecords: [number, number, number][] = [];
  /** gapHist[g] = number of consecutive-zero gaps of length g (last bin = overflow) */
  readonly gapHist = new Float64Array(64);
  lastZero = 1;
  readonly keepTerms: number;
  readonly terms: Uint32Array | null;
  private t0 = performance.now();

  constructor(opts: VanEckOptions) {
    const maxN = opts.maxN;
    this.D = opts.dense ?? Math.min(1 << 20, maxN + 1);
    this.k = opts.hashBits ?? 20;
    this.S = 2 ** this.k;
    if (maxN > 4294967295) throw new Error('positions are 32-bit: maxN < 2^32');
    // values < maxN < 2^(k+VB)
    this.VB = Math.max(0, bitsFor(maxN) - this.k);
    this.OB = 16 - this.VB;
    if (this.OB < 6) throw new Error(`hash too small for maxN: ${this.OB} offset bits`);
    if (this.k > 31) throw new Error('hashBits <= 31');
    this.OMAX = 2 ** this.OB;
    this.last = new Uint32Array(this.D);
    this.lo = new Uint32Array(this.D >= maxN ? 1 : this.S);
    this.meta = new Uint16Array(this.D >= maxN ? 1 : this.S);
    this.firstMax = Math.min(opts.firstMax ?? this.D, this.D);
    this.first = new Float64Array(this.firstMax);
    this.first[0] = 1;
    this.twiceMax = opts.twiceMax ?? 1024;
    this.twice = new Float64Array(this.twiceMax);
    this.zeroPairMax = opts.zeroPairMax ?? 64;
    this.zeroPair = new Float64Array(this.zeroPairMax);
    this.pairMax = opts.pairMax ?? 256;
    this.pairs = new Uint8Array(this.pairMax * this.pairMax);
    this.keepTerms = opts.keepTerms ?? 0;
    this.terms = this.keepTerms > 0 ? new Uint32Array(this.keepTerms + 1) : null;
    if (this.terms) this.terms[1] = 0;
  }

  /** get-and-set for a hashed value: returns the previous position (0 if new) and stores `pos` */
  private swapHashed(v: number, pos: number): number {
    const k = this.k;
    const vhi = v < 2147483648 ? v >>> k : Math.floor(v / this.S);
    const vlo = v - vhi * this.S;
    const mask = this.S - 1;
    const home = Math.imul(vlo, C) & mask;
    const lo = this.lo;
    const meta = this.meta;
    const OB = this.OB;
    const want = vhi << OB;
    const vmask = ((1 << this.VB) - 1) << OB;
    const omask = this.OMAX - 1;
    let i = home;
    for (let d = 0; d < this.OMAX; d++) {
      const m = meta[i];
      const l = lo[i];
      if (l === 0) {
        // empty: insert
        lo[i] = pos;
        meta[i] = want | d;
        this.hashed++;
        if (d > this.maxProbe) this.maxProbe = d;
        return 0;
      }
      if ((m & omask) === d && (m & vmask) === want) {
        lo[i] = pos;
        return l;
      }
      i = (i + 1) & mask;
    }
    const old = this.overflow.get(v) ?? 0;
    this.overflow.set(v, pos);
    return old;
  }

  /** advance until n = end, recording a checkpoint at each stop (sorted, > n) */
  runTo(end: number, stops: readonly number[] = []): Checkpoint[] {
    const out: Checkpoint[] = [];
    let si = 0;
    while (si < stops.length && stops[si] <= this.n) si++;
    while (this.n < end) {
      const target = si < stops.length && stops[si] < end ? stops[si] : end;
      this.advance(target);
      if (si < stops.length && this.n === stops[si]) {
        out.push(this.checkpoint());
        si++;
      }
    }
    return out;
  }

  checkpoint(): Checkpoint {
    const last = this.last;
    let m = this.mexPtr;
    while (m < this.D && last[m] !== 0) m++;
    this.mexPtr = m;
    let mex = m;
    if (m === this.D) {
      // fall back to the hash for the rare case where every dense value is present
      while (this.peek(mex) !== 0) mex++;
    }
    return {
      n: this.n,
      term: this.cur,
      zeros: this.zeros,
      max: this.max,
      mex,
      hashed: this.hashed,
      overflow: this.overflow.size,
      maxProbe: this.maxProbe,
      ms: performance.now() - this.t0,
    };
  }

  /** last position of v among a(1..n-1) — with a(n) itself counted as well */
  peek(v: number): number {
    if (v === this.cur) return this.n;
    if (v < this.D) return this.last[v];
    if (this.D >= this.lo.length && this.lo.length === 1) return 0;
    const k = this.k;
    const vhi = v < 2147483648 ? v >>> k : Math.floor(v / this.S);
    const vlo = v - vhi * this.S;
    const mask = this.S - 1;
    let i = Math.imul(vlo, C) & mask;
    const OB = this.OB;
    const want = vhi << OB;
    const vmask = ((1 << this.VB) - 1) << OB;
    for (let d = 0; d < this.OMAX; d++) {
      const m = this.meta[i];
      const l = this.lo[i];
      if (l === 0) return 0;
      if ((m & (this.OMAX - 1)) === d && (m & vmask) === want) return l;
      i = (i + 1) & mask;
    }
    return this.overflow.get(v) ?? 0;
  }

  /** the hot loop: produce terms until n = end */
  advance(end: number): void {
    let n = this.n;
    let cur = this.cur;
    let zeros = this.zeros;
    let max = this.max;
    let lastZero = this.lastZero;
    const D = this.D;
    const last = this.last;
    const first = this.first;
    const firstMax = this.firstMax;
    const twice = this.twice;
    const twiceMax = this.twiceMax;
    const zeroPair = this.zeroPair;
    const zeroPairMax = this.zeroPairMax;
    const pairs = this.pairs;
    const pairMax = this.pairMax;
    const gapHist = this.gapHist;
    const gapTop = gapHist.length - 1;
    const terms = this.terms;
    const keep = this.keepTerms;
    let maxGap = this.gapRecords.length ? this.gapRecords[this.gapRecords.length - 1][0] : 0;
    while (n < end) {
      let prev: number;
      if (cur < D) {
        prev = last[cur];
        last[cur] = n;
      } else {
        prev = this.swapHashed(cur, n);
      }
      const next = prev === 0 ? 0 : n - prev;
      // statistics on the pair (a(n), a(n+1)) = (cur, next)
      if (cur < pairMax && next < pairMax) pairs[cur * pairMax + next] = 1;
      if (cur === 0 && next < zeroPairMax && zeroPair[next] === 0) zeroPair[next] = n;
      if (next === cur && cur < twiceMax && twice[cur] === 0) twice[cur] = n + 1;
      n++;
      if (next === 0) {
        if (cur < firstMax) first[cur] = n - 1;
        zeros++;
        const g = n - lastZero;
        gapHist[g < gapTop ? g : gapTop]++;
        if (g > maxGap) {
          maxGap = g;
          this.gapRecords.push([g, n, zeros]);
        }
        lastZero = n;
      } else if (next > max) {
        max = next;
        this.records.push([n, next]);
      }
      if (n <= keep) terms![n] = next;
      cur = next;
    }
    this.n = n;
    this.cur = cur;
    this.zeros = zeros;
    this.max = max;
    this.lastZero = lastZero;
  }
}

/** textbook version with a Map, for tests */
export function vanEckNaive(N: number): number[] {
  const a = [0, 0]; // a[0] unused, a[1] = 0
  const lastPos = new Map<number, number>();
  for (let n = 1; n < N; n++) {
    const p = lastPos.get(a[n]);
    a.push(p === undefined ? 0 : n - p);
    lastPos.set(a[n], n);
  }
  return a;
}

/** Van Eck sequence started at a(1) = s (OEIS A171911-A171918 for s = 1..8) */
export function vanEckFrom(s: number, N: number): number[] {
  const a = [0, s];
  const lastPos = new Map<number, number>();
  for (let n = 1; n < N; n++) {
    const p = lastPos.get(a[n]);
    a.push(p === undefined ? 0 : n - p);
    lastPos.set(a[n], n);
  }
  return a;
}

/** decimal / power-of-two stops up to N */
export function standardStops(N: number): number[] {
  const s = new Set<number>();
  for (let p = 1; p <= N; p *= 10) for (const m of [1, 2, 5]) if (m * p <= N) s.add(m * p);
  for (let k = 0; 2 ** k <= N; k++) s.add(2 ** k);
  s.add(N);
  return [...s].sort((a, b) => a - b);
}
