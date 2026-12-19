import { describe, expect, it } from 'vitest';
import { bulletDanger, DANGER_FAR, DANGER_NEAR } from '../render/bullets';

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
});
