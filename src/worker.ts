import { VanEck, standardStops } from './vaneck.ts';

self.onmessage = (e: MessageEvent) => {
  const { N } = e.data as { N: number };
  const k = N > 3e7 ? 24 : N > 3e6 ? 22 : 20;
  const V = new VanEck({ maxN: N, dense: 1 << 20, hashBits: k, firstMax: 1 << 20, pairMax: 16, twiceMax: 16, zeroPairMax: 16 });
  const stops = standardStops(N).filter((s) => s >= 1000);
  const cps = [];
  const t0 = performance.now();
  let lastPost = t0;
  while (V.n < N) {
    const end = Math.min(N, V.n + 2e6);
    cps.push(...V.runTo(end, stops));
    const now = performance.now();
    if (now - lastPost > 120) {
      lastPost = now;
      self.postMessage({ kind: 'progress', n: V.n, N, ms: now - t0 });
    }
  }
  const fin = V.checkpoint();
  self.postMessage({
    kind: 'done',
    N,
    ms: performance.now() - t0,
    final: fin,
    checkpoints: cps,
    bytes: V.last.byteLength + V.lo.byteLength + V.meta.byteLength,
    hashBits: k,
    slots: V.S,
    records: V.records.length,
    maxGap: V.gapRecords.at(-1),
  });
};
