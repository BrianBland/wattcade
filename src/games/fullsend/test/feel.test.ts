import { describe, expect, it } from 'vitest';
import { calmMotion, landSquash, SQUASH_FLOOR, SQUASH_MIN_IMPACT } from '../render/feel';

describe('fullsend render feel', () => {
  it('soft landings and bad numbers leave the rider at rest', () => {
    expect(landSquash(0)).toBe(1);
    expect(landSquash(SQUASH_MIN_IMPACT)).toBe(1);
    expect(landSquash(NaN)).toBe(1);
    expect(landSquash(-5)).toBe(1);
  });
  it('harder landings squash more, never past the floor', () => {
    let prev = 1;
    for (let v = 2; v <= 60; v += 2) {
      const sq = landSquash(v);
      expect(sq).toBeLessThanOrEqual(prev);
      expect(sq).toBeGreaterThanOrEqual(SQUASH_FLOOR);
      expect(sq).toBeLessThan(1);
      prev = sq;
    }
    expect(landSquash(60)).toBeCloseTo(SQUASH_FLOOR, 6);
  });
  it('a bad landing bottoms out deeper than a clean one', () => {
    expect(landSquash(8, true)).toBeLessThan(landSquash(8));
    expect(landSquash(40, true)).toBeGreaterThanOrEqual(SQUASH_FLOOR);
  });
  it('calm when either fewer flashes or reduced motion is on', () => {
    expect(calmMotion(false, false)).toBe(false);
    expect(calmMotion(true, false)).toBe(true);
    expect(calmMotion(false, true)).toBe(true);
  });
});
