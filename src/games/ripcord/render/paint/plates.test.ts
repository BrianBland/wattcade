import { describe, expect, it } from 'vitest';
import { paletteLut, plateSize, resampleArea, snapToPalette } from './plates';
import { MANIFEST } from './art';

describe('plates on the art-pixel grid', () => {
  it('area-resamples premultiplied (keyed edges never pick up the dropped colour)', () => {
    // 4x1: red opaque, green transparent, blue opaque, blue opaque -> 2x1
    const src = [255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255, 0, 0, 255, 255];
    const out = resampleArea(src, 4, 1, 2, 1);
    expect(out[0]).toBeCloseTo(255, 0); // the transparent green adds no colour
    expect(out[1]).toBeCloseTo(0, 0);
    expect(out[3]).toBeCloseTo(0.5, 5); // half covered
    expect(out[6]).toBeCloseTo(255, 0);
    expect(out[7]).toBeCloseTo(1, 5);
  });

  it('snaps every pixel to the palette, cuts alpha hard and dithers a smooth ramp', () => {
    const pal = ['#000000', '#404040', '#808080', '#c0c0c0', '#ffffff'];
    const P = paletteLut(pal);
    const w = 64,
      h = 4;
    const px = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        px[i] = px[i + 1] = px[i + 2] = (x / (w - 1)) * 255;
        px[i + 3] = x < 8 ? 0.3 : 1;
      }
    const out = snapToPalette(px, w, h, P, 0.2, 0.5);
    const allowed = new Set(pal.map((c) => parseInt(c.slice(1, 3), 16)));
    const seen = new Set<number>();
    for (let i = 0; i < w * h; i++) {
      const a = out[i * 4 + 3];
      expect(a === 0 || a === 255).toBe(true);
      if ((i % w) < 8) expect(a).toBe(0);
      else {
        expect(allowed.has(out[i * 4])).toBe(true);
        seen.add(out[i * 4]);
      }
    }
    // a smooth ramp becomes stepped bands of every palette grey (no smooth gradient survives)
    expect(seen.size).toBe(pal.length);
    // and the seam between two bands is dithered, not a straight contour: some column mixes two levels
    let mixed = 0;
    for (let x = 8; x < w; x++) {
      const col = new Set<number>();
      for (let y = 0; y < h; y++) col.add(out[(y * w + x) * 4]);
      if (col.size > 1) mixed++;
    }
    expect(mixed).toBeGreaterThan(0);
  });

  it('sizes the far plate to the stage and grows it with the god, never past the shipped plate', () => {
    const a = plateSize('far', 1000, 560, 274, 243, 1, true);
    const b = plateSize('far', 1000, 560, 274, 243, 1.3, true);
    expect(a.h).toBe(Math.round(274 * 0.98));
    expect(b.h).toBeGreaterThan(a.h);
    // the 2-px grid (410 px tall) at full growth still fits the shipped height
    expect(plateSize('far', 1000, 560, 410, 380, 1.3, true).h).toBeLessThanOrEqual(560);
    const m = plateSize('mid', 589, 330, 274, 243);
    expect(m.h).toBe(Math.round(243 * 1.12));
  });

  it('ships a far and a mid plate with a palette for every set', () => {
    for (const [set, m] of Object.entries(MANIFEST.sets)) {
      expect(m.far?.pal.length, set).toBeGreaterThan(16);
      expect(m.mid?.pal.length, set).toBeGreaterThan(16);
      expect(m.mid?.keyed, set).toBe(true);
      // big enough for the 2-px grid
      expect(m.far!.h).toBeGreaterThanOrEqual(530);
      expect(m.mid!.h).toBeGreaterThanOrEqual(420);
    }
  });
});
