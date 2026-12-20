// Plates onto the art-pixel grid (v4; iter-4 review #7 "blurry upscaled sky plates"): the shipped plates are larger
// than any stage needs, so each one is area-resampled DOWN to the stage's own size, given a hard alpha edge and
// snapped to its offline palette with a 4x4 ordered dither. Every layer then reads as pixel art in limited ramps at
// whatever grid the renderer uses (2 or 3 screen px per art px) and whatever size the far plate grows to. Pure (typed
// arrays in, typed arrays out); art.ts does the decoding and canvases.
import { bayer, rgb } from './kit';

/** Area-average resample of RGBA8 pixels (sw x sh) to dw x dh, premultiplied, as RGBA floats 0..1 (colour
 *  un-premultiplied again, alpha the covered fraction). Separable box weights over the exact source footprint. */
export function resampleArea(src: ArrayLike<number>, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const taps = (n: number, d: number) => {
    const s = n / d;
    const idx: number[][] = [],
      wts: number[][] = [];
    for (let o = 0; o < d; o++) {
      const a = o * s,
        b = Math.min(n, (o + 1) * s);
      const I: number[] = [],
        W: number[] = [];
      for (let i = Math.floor(a); i < Math.ceil(b); i++) {
        const w = Math.min(b, i + 1) - Math.max(a, i);
        if (w > 1e-6) {
          I.push(Math.min(n - 1, i));
          W.push(w / (b - a));
        }
      }
      idx.push(I);
      wts.push(W);
    }
    return { idx, wts };
  };
  const tx = taps(sw, dw),
    ty = taps(sh, dh);
  // horizontal pass into premultiplied floats (sh x dw)
  const mid = new Float32Array(sh * dw * 4);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < dw; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      const I = tx.idx[x],
        W = tx.wts[x];
      for (let k = 0; k < I.length; k++) {
        const p = (y * sw + I[k]) * 4,
          al = (src[p + 3] / 255) * W[k];
        r += src[p] * al;
        g += src[p + 1] * al;
        b += src[p + 2] * al;
        a += al;
      }
      const q = (y * dw + x) * 4;
      mid[q] = r;
      mid[q + 1] = g;
      mid[q + 2] = b;
      mid[q + 3] = a;
    }
  const out = new Float32Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const I = ty.idx[y],
      W = ty.wts[y];
    for (let x = 0; x < dw; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let k = 0; k < I.length; k++) {
        const q = (I[k] * dw + x) * 4,
          w = W[k];
        r += mid[q] * w;
        g += mid[q + 1] * w;
        b += mid[q + 2] * w;
        a += mid[q + 3] * w;
      }
      const o = (y * dw + x) * 4;
      const inv = a > 1e-6 ? 1 / a : 0;
      out[o] = r * inv;
      out[o + 1] = g * inv;
      out[o + 2] = b * inv;
      out[o + 3] = a;
    }
  }
  return out;
}

/** A 32-level-per-channel lookup from RGB to the nearest palette entry (weighted RGB distance), built once per
 *  palette: snapping is then O(1) per pixel. */
export type PaletteLut = { pal: Uint8Array; lut: Uint8Array };
const luts = new Map<string, PaletteLut>();
export function paletteLut(hexes: readonly string[]): PaletteLut {
  const key = hexes.join();
  let L = luts.get(key);
  if (L) return L;
  const n = hexes.length;
  const pal = new Uint8Array(n * 3);
  hexes.forEach((h, i) => pal.set(rgb(h), i * 3));
  const lut = new Uint8Array(32768);
  for (let r = 0; r < 32; r++)
    for (let g = 0; g < 32; g++)
      for (let b = 0; b < 32; b++) {
        const R = r * 8 + 4,
          G = g * 8 + 4,
          B = b * 8 + 4;
        let best = 0,
          bd = Infinity;
        for (let i = 0; i < n; i++) {
          const dr = R - pal[i * 3],
            dg = G - pal[i * 3 + 1],
            db = B - pal[i * 3 + 2];
          const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
        lut[(r << 10) | (g << 5) | b] = best;
      }
  L = { pal, lut };
  luts.set(key, L);
  return L;
}

/** Resampled floats → RGBA8 on the palette: alpha cut hard at `cut` (keyed plates) or forced opaque, colour offset
 *  by a 4x4 ordered dither of ±spread/2 (0..1 units) and snapped to the nearest palette entry. */
export function snapToPalette(px: Float32Array, w: number, h: number, P: PaletteLut, spread = 0.035, cut: number | null = 0.5): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const s = spread * 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (cut !== null && px[i + 3] < cut) continue;
      const o = (bayer(x, y) - 0.5) * s;
      const r = Math.max(0, Math.min(255, px[i] + o)) >> 3,
        g = Math.max(0, Math.min(255, px[i + 1] + o)) >> 3,
        b = Math.max(0, Math.min(255, px[i + 2] + o)) >> 3;
      const k = P.lut[(r << 10) | (g << 5) | b] * 3;
      out[i] = P.pal[k];
      out[i + 1] = P.pal[k + 1];
      out[i + 2] = P.pal[k + 2];
      out[i + 3] = 255;
    }
  return out;
}

/** The art-px size a plate is drawn at for a stage: far plates fill the stage height (× the god's growth), mid
 *  plates ~1.1 of the play area (MJ 01's towers rise most of the frame), the near strip ~1.05 of it. Whole pixels, never under 8. */
export function plateSize(layer: 'far' | 'mid' | 'near', srcW: number, srcH: number, stageH: number, playH: number, grow = 1, god = false) {
  const H = Math.max(8, Math.round(layer === 'far' ? stageH * (god ? 0.98 : 1.12) * grow : layer === 'mid' ? playH * 1.12 : playH * 1.05));
  const h = Math.min(H, srcH);
  return { w: Math.max(8, Math.round((srcW * h) / srcH)), h };
}
