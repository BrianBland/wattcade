// Pure grid upsampling for rendering: the sim grid is coarse (1 unit cells); the renderer draws at 2× with smooth
// interpolation so slopes and shorelines don't show the grid's facets.

/** Fine-grid size for a coarse size n: 2n − 1 (every coarse sample is kept). */
export const fine = (n: number) => 2 * n - 1;

/**
 * 2× upsample `src` (nx × ny, `ch` interleaved channels) into `out` (fine(nx) × fine(ny) × ch).
 * Even fine samples copy the coarse ones; odd ones are the midpoint of a Catmull-Rom spline (`cubic`) or linear.
 * `tmp` must hold fine(nx) × ny × ch values.
 */
export function upsample2(src: ArrayLike<number>, nx: number, ny: number, out: Float32Array, tmp: Float32Array, cubic = true, ch = 1): void {
  const row = fine(nx) * ch;
  for (let j = 0; j < ny; j++) double(src, j * nx * ch, tmp, j * row, nx, ch, cubic);
  double(tmp, 0, out, 0, ny, row, cubic);
}

/** Copy `n` points of `w` values each from `src` (at `s`) to `out` (at `o`), with a midpoint between every two. */
function double(src: ArrayLike<number>, s: number, out: Float32Array, o: number, n: number, w: number, cubic: boolean): void {
  for (let i = 0; i < n; i++, s += w, o += 2 * w) {
    for (let c = 0; c < w; c++) out[o + c] = src[s + c];
    if (i === n - 1) return;
    // the points before, after and after that; past either end the last one repeats
    const a = i > 0 ? s - w : s, b = s + w, d = i < n - 2 ? b + w : b, m = o + w;
    if (cubic) for (let c = 0; c < w; c++) out[m + c] = (-src[a + c] + 9 * src[s + c] + 9 * src[b + c] - src[d + c]) / 16;
    else for (let c = 0; c < w; c++) out[m + c] = (src[s + c] + src[b + c]) / 2;
  }
}
