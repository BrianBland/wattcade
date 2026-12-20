// Pixel light (iter-3 review #6, "stacked flat light discs"; cohesion: "dithered, never smooth gradients"): every
// light, haze and fade the painter draws is a few FLAT bands whose seams are a 1-2 px ordered-dither fringe, the
// way a pixel artist paints a lamp's pool, instead of a smooth radial gradient scaled up nearest-neighbour (which
// banded into stacked discs). The stepping is pure (tested); the builders bake small canvases at their final pixel
// size, so nothing is ever scaled at draw time.
import { bayer, makeCanvas, ctx2d, rgb, type Canvas } from './kit';

/** Quantise a smooth alpha field (0..1, row-major w x h) to n flat levels (0..n), then fringe every seam: a pixel
 *  just below a brighter neighbour takes the brighter level on a checker (1 px away) or on a sparse 1-in-4 Bayer
 *  dot (2 px away), so bands meet in a short dithered edge instead of a hard contour or a wide screen door. */
export function quantize(a: ArrayLike<number>, w: number, h: number, n: number, dissolve = false, fringe = true): Uint8Array {
  const L = new Uint8Array(w * h);
  for (let i = 0; i < L.length; i++) {
    const q = a[i] * n;
    // `dissolve`: the faintest band breaks up into an ordered dither as it fades out (a glow's rim), so a light
    // never ends in a hard flat disc
    if (dissolve && q < 1) L[i] = q > 0.06 && q > bayer(i % w, (i / w) | 0) ? 1 : 0;
    else L[i] = Math.max(dissolve ? 1 : 0, Math.min(n, Math.round(q)));
  }
  if (!fringe) return L;
  const out = L.slice();
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : L[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        l = L[i];
      if (l >= n || (dissolve && l === 0)) continue;
      const n1 = Math.max(at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1));
      const n2 = Math.max(at(x - 2, y), at(x + 2, y), at(x, y - 2), at(x, y + 2));
      const b = bayer(x, y);
      if (n1 > l && b >= 0.5) out[i] = l + 1;
      else if (n2 > l && b >= 0.75) out[i] = l + 1;
    }
  return out;
}

/** How a light falls off from its centre (d = 0) to its rim (d = 1). */
export const falloff = (d: number) => (d >= 1 ? 0 : Math.pow(1 - d, 1.6));

/** A w x h block of colour c whose alpha follows `alphaAt(x, y)` (smooth, 0..1) in n flat fringed bands of at most
 *  `amax`; `core` recolours the brightest band (a lamp's hot centre). The general tool for pools, fades and fog. */
export function steppedCanvas(
  w: number,
  h: number,
  c: string,
  amax: number,
  n: number,
  alphaAt: (x: number, y: number) => number,
  core?: string,
  dissolve = false,
  fringe = true,
): Canvas {
  const cv = makeCanvas(w, h),
    g = ctx2d(cv);
  const W = cv.width,
    H = cv.height;
  const a = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = alphaAt(x, y);
  const L = quantize(a, W, H, n, dissolve, fringe);
  const img = g.createImageData(W, H),
    d = img.data;
  const [r, gg, b] = rgb(c);
  const hot = core ? rgb(core) : null;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (!l) continue;
    const top = hot && l >= n;
    d[i * 4] = top ? hot[0] : r;
    d[i * 4 + 1] = top ? hot[1] : gg;
    d[i * 4 + 2] = top ? hot[2] : b;
    d[i * 4 + 3] = Math.round((255 * amax * l) / n);
  }
  g.putImageData(img, 0, 0);
  return cv;
}

export type PoolSpec = {
  /** Radii in art px (an ellipse when they differ). */
  rx: number;
  ry: number;
  /** Light colour, and the colour of the innermost band (a hot core) when set. */
  c: string;
  core?: string;
  /** Flat bands (2-3) and the alpha of the brightest. */
  n: number;
  a: number;
};

/** A pool of light at its final size, centred on (ceil(rx), ceil(ry)). */
export function poolCanvas(p: PoolSpec): Canvas {
  const RX = Math.max(1, Math.ceil(p.rx)),
    RY = Math.max(1, Math.ceil(p.ry));
  return steppedCanvas(RX * 2 + 1, RY * 2 + 1, p.c, p.a, p.n, (x, y) => falloff(Math.hypot((x - RX) / p.rx, (y - RY) / p.ry)), p.core, true);
}

/** Piecewise-linear interpolation through [position, value] stops (positions ascending, 0..1). */
export function stops(s: ReadonlyArray<readonly [number, number]>, t: number): number {
  if (t <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++)
    if (t <= s[i][0]) {
      const [p0, v0] = s[i - 1],
        [p1, v1] = s[i];
      return v0 + ((v1 - v0) * (t - p0)) / Math.max(1e-6, p1 - p0);
    }
  return s[s.length - 1][1];
}

/** A vertical fade of colour c through alpha stops (absolute alpha), in n flat fringed bands: the pixel-art
 *  stand-in for a linear gradient. */
export function fadeV(w: number, h: number, c: string, s: ReadonlyArray<readonly [number, number]>, n = 4): Canvas {
  let amax = 0;
  for (const [, v] of s) amax = Math.max(amax, v);
  if (amax <= 0) return makeCanvas(w, h);
  return steppedCanvas(w, h, c, amax, n, (_x, y) => stops(s, (y + 0.5) / Math.max(1, h)) / amax);
}

const fades = new Map<string, { cv: Canvas; p: CanvasPattern | null }>();
/** Fill (x, y, w, h) with a vertical stepped fade of c through alpha `s` (fadeV), as a cached 64 px wide pattern:
 *  cheap enough for chunk bakes and per-frame haze bands, and it obeys the context's clip and composite op. */
export function fadeFill(g: CanvasRenderingContext2D, c: string, s: ReadonlyArray<readonly [number, number]>, x: number, y: number, w: number, h: number, n = 4) {
  const W = Math.round(w),
    H = Math.round(h);
  if (W <= 0 || H <= 0) return;
  const key = c + '|' + s.map((p) => p[0].toFixed(3) + ':' + p[1].toFixed(3)).join(';') + '|' + H + '|' + n;
  let e = fades.get(key);
  if (e) {
    fades.delete(key);
    fades.set(key, e);
  } else {
    const cv = fadeV(64, H, c, s, n);
    e = { cv, p: g.createPattern(cv, 'repeat-x') };
    fades.set(key, e);
    while (fades.size > 96) {
      const k = fades.keys().next().value as string;
      const old = fades.get(k)!;
      old.cv.width = old.cv.height = 0;
      fades.delete(k);
    }
  }
  g.save();
  g.translate(Math.round(x), Math.round(y));
  if (e.p) {
    g.fillStyle = e.p;
    g.fillRect(0, 0, W, H);
  } else for (let px = 0; px < W; px += 64) g.drawImage(e.cv, px, 0);
  g.restore();
}

/** Drops the cached fades (their patterns may belong to a context that is gone). */
export function clearFades() {
  for (const e of fades.values()) e.cv.width = e.cv.height = 0;
  fades.clear();
}
