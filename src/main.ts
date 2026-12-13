import './style.css';
import { vanEckNaive } from './vaneck.ts';
import page from '../runs/page.json';

interface Cp {
  n: number;
  term: number;
  zeros: number;
  max: number;
  mex: number;
}
interface OeisRow {
  id: string;
  what: string;
  checked: number;
  matched: number;
  skipped?: number;
  note?: string;
}
interface Check {
  claim: string;
  source: string;
  status: 'ok' | 'ng' | 'note';
  detail: string;
}
interface Page {
  N: number;
  seconds: number;
  mb: number;
  checkpoints: Cp[];
  gapWindows: [number, number, number][]; // [from, to, mean gap]
  oeis: OeisRow[];
  oeisChecked: number;
  extensions: Record<string, { from: number; to: number; note: string }>;
  checks: Check[];
  maxGap: [number, number];
  missingBelow1e7: number;
  missingPairs: number;
  pairMax: number;
}
const P = page as unknown as Page;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (x: number) => x.toLocaleString('en-US');
const sup = (k: number) => `10<sup>${k}</sup>`;
function pretty(n: number): string {
  const e = Math.floor(Math.log10(n));
  const m = n / 10 ** e;
  if (m === 1) return sup(e);
  if (Number.isInteger(m)) return `${m}·${sup(e)}`;
  const b = Math.round(Math.log2(n));
  if (2 ** b === n) return `2<sup>${b}</sup>`;
  return fmt(n);
}
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// ---------- lede ----------
const last = P.checkpoints[P.checkpoints.length - 1];
$('lede').innerHTML =
  `This page streams it to <b>${pretty(P.N)}</b> terms in Node (${Math.round(P.seconds)} s on one thread, ${fmt(Math.round(P.mb))} MB of tables) ` +
  `and to 10<sup>8</sup> in your browser. At ${pretty(last.n)}: <b>${fmt(last.zeros)}</b> zeros (= distinct values), ` +
  `largest term <b>${fmt(last.max)}</b>, smallest value never seen <b>${fmt(last.mex)}</b>. ` +
  `<b>${fmt(P.oeisChecked)}</b> values from ${P.oeis.length} OEIS b-files rechecked: all match.`;

// ---------- the first terms, with the look-back ----------
const A = vanEckNaive(200000);
function drawTerms(): void {
  const el = $('terms');
  const M = 72;
  for (let n = 1; n <= M; n++) {
    const s = document.createElement('span');
    s.textContent = String(A[n]);
    if (A[n] === 0) s.className = 'z';
    s.dataset.n = String(n);
    el.appendChild(s);
  }
  const spans = [...el.children] as HTMLElement[];
  const clear = () => spans.forEach((x) => x.classList.remove('cur', 'src', 'ref'));
  el.addEventListener('mouseover', (e) => {
    const t = e.target as HTMLElement;
    if (!t.dataset.n) return;
    clear();
    const n = Number(t.dataset.n);
    t.classList.add('cur');
    if (n === 1) {
      $('explain').innerHTML = 'a(1) = 0 by definition.';
      return;
    }
    const prev = A[n - 1];
    spans[n - 2].classList.add('src');
    if (A[n] === 0) {
      $('explain').innerHTML = `a(${n}) = 0 because a(${n - 1}) = ${prev} appears for the first time.`;
    } else {
      const m = n - 1 - A[n];
      spans[m - 1].classList.add('ref');
      $('explain').innerHTML = `a(${n}) = ${A[n]}: a(${n - 1}) = ${prev} was last seen at n = ${m}, ${A[n]} steps back.`;
    }
  });
  el.addEventListener('mouseleave', clear);
}
drawTerms();

// ---------- scatter ----------
function drawScatter(M: number): void {
  const cv = $<HTMLCanvasElement>('scatter');
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  const L = 70;
  const R = 20;
  const T = 16;
  const B = 40;
  g.clearRect(0, 0, W, H);
  g.font = '22px ui-monospace, monospace';
  g.fillStyle = css('--dim');
  g.strokeStyle = css('--line');
  g.lineWidth = 1;
  const x = (n: number) => L + ((n - 1) / (M - 1)) * (W - L - R);
  const y = (v: number) => H - B - (v / M) * (H - T - B);
  for (let i = 0; i <= 4; i++) {
    const v = (M * i) / 4;
    g.beginPath();
    g.moveTo(L, y(v));
    g.lineTo(W - R, y(v));
    g.stroke();
    g.fillText(fmt(Math.round(v)), 4, y(v) + 7);
    g.fillText(fmt(Math.round(v)), Math.min(x(Math.max(1, v)) - 10, W - R - 90), H - 8);
  }
  g.setLineDash([6, 6]);
  g.strokeStyle = css('--down');
  g.beginPath();
  g.moveTo(x(1), y(0));
  g.lineTo(x(M), y(M));
  g.stroke();
  g.setLineDash([]);
  g.fillStyle = css('--accent');
  const r = M <= 1000 ? 5 : M <= 10000 ? 3 : 2;
  g.globalAlpha = M <= 10000 ? 0.9 : M <= 100000 ? 0.5 : 0.35;
  for (let n = 1; n <= M; n++) g.fillRect(x(n) - r / 2, y(A[n]) - r / 2, r, r);
  g.globalAlpha = 1;
  let best = 0;
  let at = 1;
  for (let n = 2; n <= M; n++) if (A[n] / n > best) [best, at] = [A[n] / n, n];
  $('scNote').innerHTML =
    `Dashed line: a(n) = n. The highest point relative to n in this range is a(${fmt(at)}) = ${fmt(A[at])} ` +
    `(${(100 * best).toFixed(1)}% of n): a value that last appeared near the very start.`;
}
const scSel = $<HTMLSelectElement>('scN');
for (const m of [1000, 10000, 100000, 200000]) scSel.add(new Option(fmt(m), String(m)));
scSel.value = '10000';
scSel.onchange = () => drawScatter(Number(scSel.value));
drawScatter(10000);

// ---------- worker run ----------
const runSel = $<HTMLSelectElement>('runN');
for (const m of [1e6, 1e7, 3e7, 1e8]) runSel.add(new Option(pretty(m).replace(/<\/?sup>/g, (t) => (t === '<sup>' ? '^' : '')), String(m)));
runSel.value = String(1e7);
let worker: Worker | null = null;
$('run').onclick = () => {
  worker?.terminate();
  const N = Number(runSel.value);
  worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  $('runOut').innerHTML = `<progress max="1" value="0"></progress>`;
  $('runStats').hidden = true;
  worker.postMessage({ N });
  worker.onmessage = (e) => {
    const d = e.data;
    if (d.kind === 'progress') {
      $('runOut').innerHTML = `<progress max="${d.N}" value="${d.n}"></progress> n = ${fmt(d.n)} · ${(d.ms / 1000).toFixed(1)} s`;
      return;
    }
    const f = d.final;
    const ref = P.checkpoints.find((c) => c.n === d.N);
    const same = ref && ref.zeros === f.zeros && ref.max === f.max && ref.mex === f.mex && ref.term === f.term;
    $('runOut').innerHTML =
      `${fmt(d.N)} terms in <b>${(d.ms / 1000).toFixed(2)} s</b> (${((d.N / d.ms) * 1e-3).toFixed(1)} M terms/s), ` +
      `tables ${fmt(Math.round(d.bytes / 2 ** 20))} MB, hash 2<sup>${d.hashBits}</sup> slots, longest probe ${f.maxProbe}. ` +
      (ref ? (same ? '<span class="ok">✓ same as the Node run</span>' : '<span class="ng">✗ differs from the Node run</span>') : '');
    const st = $('runStats');
    st.hidden = false;
    st.innerHTML =
      `<div><span class="k">a(n)</span><b>${fmt(f.term)}</b></div>` +
      `<div><span class="k">zeros</span><b>${fmt(f.zeros)}</b></div>` +
      `<div><span class="k">max</span><b>${fmt(f.max)}</b></div>` +
      `<div><span class="k">smallest missing</span><b>${fmt(f.mex)}</b></div>` +
      `<div><span class="k">mean gap</span><b>${(d.N / f.zeros).toFixed(3)}</b></div>` +
      `<div><span class="k">hashed values</span><b>${fmt(f.hashed)}</b></div>` +
      `<div><span class="k">records</span><b>${fmt(d.records)}</b></div>` +
      `<div><span class="k">longest 0-gap</span><b>${d.maxGap ? d.maxGap[0] : '-'}</b></div>`;
  };
};

// ---------- log-x chart helper ----------
function logChart(
  id: string,
  series: { pts: [number, number][]; color: string; dash?: number[]; dots?: boolean }[],
  yLog: boolean,
  yLabel: (v: number) => string,
): void {
  const cv = $<HTMLCanvasElement>(id);
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const H = cv.height;
  const L = 90;
  const R = 20;
  const T = 16;
  const B = 40;
  const all = series.flatMap((s) => s.pts);
  const x0 = Math.log10(Math.min(...all.map((p) => p[0])));
  const x1 = Math.log10(Math.max(...all.map((p) => p[0])));
  const fy = (v: number) => (yLog ? Math.log10(v) : v);
  const ys = all.map((p) => fy(p[1]));
  let y0 = Math.min(...ys);
  let y1 = Math.max(...ys);
  if (!yLog) [y0, y1] = [Math.floor(y0), Math.ceil(y1)];
  else [y0, y1] = [Math.floor(y0), Math.ceil(y1)];
  const X = (n: number) => L + ((Math.log10(n) - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v: number) => H - B - ((fy(v) - y0) / (y1 - y0)) * (H - T - B);
  g.clearRect(0, 0, W, H);
  g.font = '22px ui-monospace, monospace';
  g.strokeStyle = css('--line');
  g.fillStyle = css('--dim');
  for (let k = Math.ceil(x0); k <= Math.floor(x1); k++) {
    g.beginPath();
    g.moveTo(X(10 ** k), T);
    g.lineTo(X(10 ** k), H - B);
    g.stroke();
    g.fillText(`1e${k}`, Math.min(X(10 ** k) - 20, W - 60), H - 10);
  }
  const step = yLog ? 1 : Math.max(1, Math.round((y1 - y0) / 6));
  for (let v = y0; v <= y1; v += step) {
    const val = yLog ? 10 ** v : v;
    g.beginPath();
    g.moveTo(L, Y(val));
    g.lineTo(W - R, Y(val));
    g.stroke();
    g.fillText(yLabel(val), 4, Y(val) + 7);
  }
  for (const s of series) {
    g.strokeStyle = s.color;
    g.fillStyle = s.color;
    g.lineWidth = 2.5;
    g.setLineDash(s.dash ?? []);
    if (s.dots) {
      for (const [n, v] of s.pts) {
        g.beginPath();
        g.arc(X(n), Y(v), 6, 0, 2 * Math.PI);
        g.fill();
      }
    } else {
      g.beginPath();
      s.pts.forEach(([n, v], i) => (i ? g.lineTo(X(n), Y(v)) : g.moveTo(X(n), Y(v))));
      g.stroke();
    }
    g.setLineDash([]);
  }
}

// ---------- gaps ----------
{
  const pts = P.gapWindows.map(([a, b, m]) => [Math.sqrt(a * b), m] as [number, number]);
  const lg = pts.map(([n]) => [n, Math.log10(n)] as [number, number]);
  logChart(
    'gaps',
    [
      { pts: lg, color: css('--down'), dash: [8, 8] },
      { pts, color: css('--accent') },
    ],
    false,
    (v) => v.toFixed(0),
  );
  const lastW = P.gapWindows[P.gapWindows.length - 1];
  $('gapNote').innerHTML =
    `Gold: mean distance between consecutive 0s inside [n, 2n] or [n, 2.5n] (checkpoint to checkpoint), plotted at the window's middle; dashed blue: log<sub>10</sub> n. ` +
    `In the last window (${fmt(lastW[0])} … ${fmt(lastW[1])}) the mean gap is <b>${lastW[2].toFixed(3)}</b> against log<sub>10</sub> = ${Math.log10(Math.sqrt(lastW[0] * lastW[1])).toFixed(3)}. ` +
    `Longest gap seen: <b>${P.maxGap[0]}</b> terms (ending at n = ${fmt(P.maxGap[1])}).`;
}

// ---------- mex ----------
{
  const pts = P.checkpoints.filter((c) => c.n >= 10).map((c) => [c.n, c.mex] as [number, number]);
  const pub: [number, number][] = [
    [318e9, 645315850],
    [1e12, 1732029957],
  ];
  logChart(
    'mex',
    [
      { pts, color: css('--accent') },
      { pts: pub, color: css('--down'), dots: true },
    ],
    true,
    (v) => (v >= 1e3 ? `1e${Math.round(Math.log10(v))}` : String(v)),
  );
  const c6 = P.checkpoints.find((c) => c.n === 1e6)!;
  const slope = Math.log(last.mex / c6.mex) / Math.log(last.n / c6.n);
  $('mexNote').innerHTML =
    `Gold: smallest value not among a(1..n), our run. Blue dots: Rokicki (n = 3.18·10<sup>11</sup>: 645,315,850) and Chaffin ` +
    `(n = 10<sup>12</sup>: 1,732,029,957), beyond our reach and shown for scale. At ${pretty(last.n)} there are ` +
    `<b>${fmt(P.missingBelow1e7)}</b> values below 10<sup>7</sup> that have not appeared yet; from 10<sup>6</sup> to ${pretty(last.n)} it climbed like n<sup>${slope.toFixed(2)}</sup>, ` +
    `so the data are consistent with "every number shows up", without proving anything.`;
}

// ---------- side tables ----------
{
  const rows = P.checkpoints.filter((c) => c.n >= 1000 && Number.isInteger(Math.log10(c.n) * 1e6 / 1e6) && [1, 2, 5].includes(c.n / 10 ** Math.floor(Math.log10(c.n))));
  $('cpTable').innerHTML =
    `<tr><th>n</th><th class="r">zeros</th><th class="r">max</th><th class="r">smallest missing</th></tr>` +
    rows.map((c) => `<tr><td>${pretty(c.n)}</td><td class="num">${fmt(c.zeros)}</td><td class="num">${fmt(c.max)}</td><td class="num">${fmt(c.mex)}</td></tr>`).join('');
  $('oeisTable').innerHTML =
    `<tr><th>OEIS</th><th>what</th><th class="r">match</th></tr>` +
    P.oeis
      .map(
        (r) =>
          `<tr title="${r.note ?? ''}${r.skipped ? ` (${r.skipped} entries beyond n = ${fmt(P.N)})` : ''}"><td><a href="https://oeis.org/${r.id}">${r.id}</a></td><td style="white-space:normal">${r.what}</td>` +
          `<td class="num ${r.matched === r.checked ? 'ok' : 'ng'}">${fmt(r.matched)}/${fmt(r.checked)}</td></tr>`,
      )
      .join('');
  $('checks').innerHTML = P.checks
    .map(
      (c) =>
        `<div class="claim"><span class="${c.status === 'ok' ? 'ok' : c.status === 'ng' ? 'ng' : 'warn'}">${c.status === 'ok' ? '✓' : c.status === 'ng' ? '✗' : '•'}</span> ` +
        `${c.claim} <span class="src">— ${c.source}</span><div class="res">${c.detail}</div></div>`,
    )
    .join('');
}
