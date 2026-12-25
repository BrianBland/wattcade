/** Small numeric helpers shared by the analysis stages (pure). */

/** The finite values of `xs`, ascending. A typed array sorts plain numbers without calling back into JS. */
function ascending(xs: ArrayLike<number>): Float64Array {
  const a = new Float64Array(xs).sort(); // -Infinity first; Infinity, then NaN last
  let lo = 0, hi = a.length;
  while (lo < hi && a[lo] === -Infinity) lo++;
  while (hi > lo && !(a[hi - 1] < Infinity)) hi--;
  return a.subarray(lo, hi);
}
function quantile(a: Float64Array, p: number): number {
  if (!a.length) return 0;
  const i = Math.min(a.length - 1, Math.max(0, (a.length - 1) * p));
  const lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}

export const percentile = (xs: ArrayLike<number>, p: number) => quantile(ascending(xs), p);
export const median = (xs: ArrayLike<number>) => percentile(xs, 0.5);

export function mean(xs: ArrayLike<number>): number {
  let s = 0; for (let i = 0; i < xs.length; i++) s += xs[i];
  return xs.length ? s / xs.length : 0;
}

export function std(xs: ArrayLike<number>): number {
  const m = mean(xs); let s = 0;
  for (let i = 0; i < xs.length; i++) s += (xs[i] - m) ** 2;
  return xs.length ? Math.sqrt(s / xs.length) : 0;
}

/** Centred moving average with window `w` samples (odd-ised). */
export function smooth(xs: ArrayLike<number>, w: number): Float32Array {
  const n = xs.length, h = Math.max(0, Math.floor(w / 2)), out = new Float32Array(n);
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + xs[i];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - h), b = Math.min(n, i + h + 1); out[i] = (pre[b] - pre[a]) / (b - a); }
  return out;
}

/** Map to 0..1 between the p-low and p-high percentiles, clamped. */
export function normalise(xs: ArrayLike<number>, pLo = 0.05, pHi = 0.98): Float32Array {
  const sorted = ascending(xs), lo = quantile(sorted, pLo), hi = quantile(sorted, pHi), d = hi - lo || 1;
  const out = new Float32Array(xs.length);
  for (let i = 0; i < xs.length; i++) out[i] = Math.min(1, Math.max(0, (xs[i] - lo) / d));
  return out;
}

/** Linear-interpolated resample of a series at `rateIn` Hz to `rateOut` Hz over `durationS`. */
export function resampleSeries(xs: ArrayLike<number>, rateIn: number, rateOut: number, durationS: number, offsetS = 0): number[] {
  const n = Math.max(1, Math.round(durationS * rateOut)), out: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / rateOut) - offsetS) * rateIn;
    const a = Math.max(0, Math.min(xs.length - 1, Math.floor(x))), b = Math.min(xs.length - 1, a + 1), f = Math.min(1, Math.max(0, x - a));
    out[i] = xs.length ? xs[a] * (1 - f) + xs[b] * f : 0;
  }
  return out;
}

export const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * `list.map(f)` for a list that is mapped again each time a little of it changes: results are kept for the items that are still
 * there (the same number or object) before and after the change. `f` may look at up to `reach` neighbours on each side.
 */
export class KeptMap<T, U> {
  private from: readonly T[] = [];
  private to: U[] = [];
  constructor(private reach = 0) {}
  map(list: readonly T[], f: (x: T, i: number) => U): U[] {
    const { from, to: old } = this, n = list.length, m = from.length; let a = 0, z = 0;
    while (a < n && a < m && list[a] === from[a]) a++;
    if (a === n && a === m) return old;
    while (z < n - a && z < m - a && list[n - 1 - z] === from[m - 1 - z]) z++;
    const to = new Array<U>(n);
    for (let i = 0; i < n; i++) to[i] = i < a - this.reach ? old[i] : i >= n - z + this.reach ? old[i - n + m] : f(list[i], i);
    this.from = list.slice(); this.to = to;
    return to;
  }
}

/** Index of the first of the ordered `xs` whose time `at` is `t` or later (their number when all are earlier). */
export function firstFrom<T>(xs: readonly T[], t: number, at: (x: T) => number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at(xs[m]) < t) lo = m + 1; else hi = m; }
  return lo;
}

/** Index of the nearest value in a sorted array. */
export function nearestIndex(sorted: ArrayLike<number>, x: number): number {
  let lo = 0, hi = sorted.length - 1;
  if (hi < 0) return -1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (sorted[m] <= x) lo = m; else hi = m; }
  return Math.abs(sorted[lo] - x) <= Math.abs(sorted[hi] - x) ? lo : hi;
}
