import { describe, expect, it } from 'vitest';
import { applyExpo } from './mapping';

describe('applyExpo', () => {
  it('keeps 0 and ±1 fixed and softens partial deflection', () => {
    expect(applyExpo(0, 2)).toBe(0);
    expect(applyExpo(1, 2)).toBe(1);
    expect(applyExpo(-1, 2)).toBe(-1);
    expect(applyExpo(0.5, 2)).toBeCloseTo(0.25);
    expect(applyExpo(-0.5, 2)).toBeCloseTo(-0.25);
  });
});
