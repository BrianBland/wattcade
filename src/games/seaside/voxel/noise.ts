// Small deterministic value noise for procedural scenes.
import { valueNoise } from '../../../core/noise';
export function hash2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const noise2 = (x: number, y: number, seed = 0) => valueNoise(hash2, x, y, seed);

/** Fractal noise in roughly [0, 1). */
export function fbm(x: number, y: number, oct = 4, seed = 0): number {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { s += noise2(x * f, y * f, seed + i * 17) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return s / norm;
}

export { clamp, clamp01, ease, lerp, smoothstep as smooth } from '../../../core/feel';
