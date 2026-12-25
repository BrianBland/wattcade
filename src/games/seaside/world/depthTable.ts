// Tables over depth u (metres along −z) for the winding gut and cave: a value every `du` metres, read linearly.
export function depthTable(u0: number, u1: number, du: number) {
  const n = Math.round((u1 - u0) / du) + 1;
  const table = (f: (u: number) => number) => { const t = new Float64Array(n); for (let i = 0; i < n; i++) t[i] = f(u0 + i * du); return t; };
  const read = (t: Float64Array, u: number) => { const f = Math.max(0, Math.min(n - 1.001, (u - u0) / du)), i = Math.floor(f), k = f - i; return t[i] + (t[i + 1] - t[i]) * k; };
  /** Arc length along a centreline table from u = 0. */
  const arc = (cx: Float64Array) => {
    const t = new Float64Array(n), i0 = Math.round(-u0 / du);
    for (let i = i0 + 1; i < n; i++) t[i] = t[i - 1] + Math.hypot(du, cx[i] - cx[i - 1]);
    for (let i = i0 - 1; i >= 0; i--) t[i] = t[i + 1] - Math.hypot(du, cx[i + 1] - cx[i]);
    return t;
  };
  /** Depth at which an arc-length table reaches `s`. */
  const uAt = (S: Float64Array, s: number) => {
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] < s) lo = m; else hi = m; }
    return u0 + (lo + Math.max(0, Math.min(1, (s - S[lo]) / (S[hi] - S[lo] || 1)))) * du;
  };
  return { n, table, read, arc, uAt };
}
