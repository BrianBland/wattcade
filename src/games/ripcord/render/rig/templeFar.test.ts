import { describe, expect, it } from 'vitest';
import { farBob, farFoot } from './templeFar';

describe('the War Temple on the horizon (v5b stakes)', () => {
  it('holds still with motion off', () => {
    expect(farBob(0.2, 0)).toBe(0);
    expect(farBob(0.2, 1)).toBe(1);
  });

  it('stands on the skyline behind the mid city, never hanging over the horizon', () => {
    const y = farFoot(100, 180, 240);
    expect(y).toBeGreaterThan(100);
    expect(y).toBeLessThan(180);
  });
});
