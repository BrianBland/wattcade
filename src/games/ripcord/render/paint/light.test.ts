import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { falloff, quantize, stops } from './light';

const radial = (R: number) => {
  const w = R * 2 + 1,
    a = new Float32Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) a[y * w + x] = falloff(Math.hypot(x - R, y - R) / R);
  return { w, a };
};

describe('pixel light', () => {
  it('steps a light into n flat bands, never a smooth ramp', () => {
    const { w, a } = radial(30);
    const L = quantize(a, w, w, 3);
    const seen = new Set(L);
    expect([...seen].every((l) => l >= 0 && l <= 3)).toBe(true);
    expect(seen.size).toBe(4); // off + three bands
    // the centre is the hot band, the corners are dark
    expect(L[30 * w + 30]).toBe(3);
    expect(L[0]).toBe(0);
  });

  it('meets its bands in a short dithered seam, not a hard contour', () => {
    // a horizontal ramp: away from the seams each band is flat; at a seam both levels interleave within 2 px
    const w = 64,
      h = 8,
      a = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = x / (w - 1);
    const L = quantize(a, w, h, 2);
    const col = (x: number) => new Set(Array.from({ length: h }, (_, y) => L[y * w + x]));
    expect(col(5)).toEqual(new Set([0]));
    expect(col(32)).toEqual(new Set([1]));
    expect(col(60)).toEqual(new Set([2]));
    // the 0→1 seam sits near x = 16: some column just below it mixes both levels
    const mixed = [13, 14, 15, 16].some((x) => col(x).size > 1);
    expect(mixed).toBe(true);
  });

  it('dissolves a glow rim into ordered dither instead of ending in a flat disc', () => {
    const { w, a } = radial(30);
    const hard = quantize(a, w, w, 3),
      soft = quantize(a, w, w, 3, true);
    // walk out along a row: the soft rim switches on and off (dither) where the hard one is one flat run
    const row = (L: Uint8Array) => Array.from({ length: 30 }, (_, i) => L[30 * w + 30 + i]);
    const flips = (r: number[]) => r.slice(1).filter((v, i) => (v > 0) !== (r[i] > 0)).length;
    expect(flips(row(hard))).toBe(1);
    expect(flips(row(soft))).toBeGreaterThan(1);
  });

  it('interpolates fade stops', () => {
    const s = [
      [0, 0],
      [0.5, 1],
      [1, 0.2],
    ] as const;
    expect(stops(s, -1)).toBe(0);
    expect(stops(s, 0.25)).toBeCloseTo(0.5);
    expect(stops(s, 0.75)).toBeCloseTo(0.6);
    expect(stops(s, 2)).toBe(0.2);
  });

  it('leaves no smooth canvas gradient in the painter (cohesion: dithered steps only)', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts') && !n.endsWith('.test.ts'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(src, f).not.toMatch(/create(Linear|Radial)Gradient/);
    }
  });
});
