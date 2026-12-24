import { describe, it, expect } from 'vitest';
import { shimmerBands, stepBlend } from '../render/overdrive';

describe('overdrive visuals', () => {
  it('blends in fast and out slowly', () => {
    let b = 0;
    for (let i = 0; i < 30; i++) b = stepBlend(b, true, 1 / 60);
    expect(b).toBeGreaterThan(0.9);
    let c = 1;
    for (let i = 0; i < 30; i++) c = stepBlend(c, false, 1 / 60);
    expect(c).toBeGreaterThan(0.3);
    expect(c).toBeLessThan(1);
  });
  it('heat shimmer stays at the edges and above the HUD line, and vanishes when cold', () => {
    expect(shimmerBands(1, 1366, 900, 0)).toEqual([]);
    const bands = shimmerBands(3.7, 1366, 900, 1);
    expect(bands.length).toBeGreaterThan(0);
    for (const b of bands) {
      expect(b.y).toBeLessThan(900);
      const edge = b.x <= 0 || b.x + b.w >= 1366 - 1 || b.y === 0;
      expect(edge).toBe(true);
    }
  });
});
