import { describe, expect, it } from 'vitest';
import { GOD_GROW, HI, farPlace, midPlace } from './hires';
import { stageSize, playH } from './stage';

describe('hi-res plates', () => {
  it('ships a far and a mid plate per district within the byte budget', () => {
    const plates = Object.entries(HI.plates);
    expect(plates.filter(([k]) => k.startsWith('far-'))).toHaveLength(7);
    expect(plates.filter(([k]) => k.startsWith('mid-'))).toHaveLength(7);
    // the v5 brief: <= 3 MB of new shipped bytes in all
    expect(plates.reduce((s, [, p]) => s + p.bytes, 0)).toBeLessThan(3 * 1024 * 1024);
    for (const [k, p] of plates) {
      // at least the device height of a 1180x820 iPad at DPR 1.5 for the play area's plates
      expect(p.h, k).toBeGreaterThanOrEqual(1000);
      if (k.startsWith('mid-')) expect(p.base, k).toMatch(/^#[0-9a-f]{6}$/);
      else expect(p.horizon, k).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('covers the sky with the far plate and lets the god loom closer as the ride goes on', () => {
    const s = stageSize(1180, 820, 3, 92);
    const ph = playH(s);
    for (const [k, m] of Object.entries(HI.plates)) {
      if (!k.startsWith('far-')) continue;
      const a = farPlace(m, s, ph, 0, 0, 0.025, 0);
      const b = farPlace(m, s, ph, 0, 0, 0.025, 1);
      // the plate's top never drops into view (the horizon colour only continues below it)
      expect(a.y0, k).toBeLessThanOrEqual(0);
      expect(a.W, k).toBeGreaterThan(s.w * 0.5);
      if (m.god) expect(b.H / a.H, k).toBeCloseTo(1 + GOD_GROW, 5);
      else expect(b.H, k).toBe(a.H);
    }
  });

  it('stands the mid city over the play area with its foot below it', () => {
    const s = stageSize(1180, 820, 3, 92);
    const ph = playH(s);
    for (const [k, m] of Object.entries(HI.plates)) {
      if (!k.startsWith('mid-')) continue;
      const p = midPlace(m, ph, 0);
      expect(p.bottom, k).toBeGreaterThan(ph);
      expect(p.y0, k).toBeLessThan(ph * 0.3);
    }
  });
});
