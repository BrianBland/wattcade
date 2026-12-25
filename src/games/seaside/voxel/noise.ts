// Small deterministic value noise for procedural scenes.
import { cellNoise } from '../../../core/noise';
export function hash2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  return cellNoise(x - xi, y - yi, hash2(xi, yi, seed), hash2(xi + 1, yi, seed), hash2(xi, yi + 1, seed), hash2(xi + 1, yi + 1, seed));
}

/** Fractal noise in roughly [0, 1). */
export function fbm(x: number, y: number, oct = 4, seed = 0): number {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { s += noise2(x * f, y * f, seed + i * 17) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return s / norm;
}

export { clamp, clamp01, ease, lerp, smoothstep as smooth } from '../../../core/feel';
