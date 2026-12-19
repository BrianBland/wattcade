import { describe, expect, it } from 'vitest';
import { bulletDanger, DANGER_FAR, DANGER_NEAR, DANGER_TTI_FAR } from '../render/bullets';

describe('bulletDanger', () => {
  it('is full inside DANGER_NEAR and zero at or beyond DANGER_FAR', () => {
    expect(bulletDanger(0, 0)).toBe(1);
    expect(bulletDanger(DANGER_NEAR * 0.6, DANGER_NEAR * 0.6)).toBe(1);
    expect(bulletDanger(DANGER_FAR, 0)).toBe(0);
    expect(bulletDanger(0, -40)).toBe(0);
  });
  it('fades monotonically in between and stays in 0..1', () => {
    let prev = 1;
    for (let d = DANGER_NEAR; d <= DANGER_FAR; d += 0.5) {
      const k = bulletDanger(d, 0);
      expect(k).toBeGreaterThanOrEqual(0); expect(k).toBeLessThanOrEqual(1); expect(k).toBeLessThanOrEqual(prev);
      prev = k;
    }
    const mid = bulletDanger((DANGER_NEAR + DANGER_FAR) / 2, 0);
    expect(mid).toBeGreaterThan(0.4); expect(mid).toBeLessThan(0.6);
  });
  it('covers about two ship widths (sim hit radius 3.5)', () => {
    expect(bulletDanger(10, 0)).toBeGreaterThan(0);
  });
  it('is off when no craft position is given', () => {
    expect(bulletDanger(NaN, NaN)).toBe(0);
  });
  it('lights fast incoming bullets earlier by time to impact', () => {
    const slow = bulletDanger(0, -30, 0, 10), fast = bulletDanger(0, -30, 0, 120);
    expect(slow).toBe(0); // baseline: 3 s out, distance-only is off
    expect(fast).toBe(1); // 0.25 s out
    expect(bulletDanger(0, -30, 0, 30 / ((DANGER_TTI_FAR + 0.3) / 2))).toBeGreaterThan(0);
  });
  it('ignores bullets moving away or set to miss wide', () => {
    expect(bulletDanger(0, -30, 0, -120)).toBe(0);
    expect(bulletDanger(20, -30, 0, 120)).toBe(0);
    expect(bulletDanger(0, -30, 0, 120)).toBe(1);
  });
  it('never lowers the distance ramp and stays finite', () => {
    for (const d of [4, 7, 10, 12]) expect(bulletDanger(d, 0, 0, 50)).toBeGreaterThanOrEqual(bulletDanger(d, 0));
    expect(bulletDanger(NaN, NaN, 0, 100)).toBe(0);
    expect(bulletDanger(0, -30, NaN, NaN)).toBe(0);
  });
});
