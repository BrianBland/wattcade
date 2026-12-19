import { describe, expect, it } from 'vitest';
import { createSpring } from '../../../core/feel';
import { HIT_POP_S, hitFlash, hitPopScale, hitPulse, hurtKick } from '../render/hitFeel';

describe('squadron hit feel', () => {
  it('pops at the hit and settles back to rest', () => {
    expect(hitPulse(0)).toBe(1);
    expect(hitPopScale(0, 1)).toBeCloseTo(1.16);
    expect(hitFlash(0, 1)).toBeGreaterThan(1);
    let prev = hitPopScale(0, 1);
    for (let age = 0.01; age < HIT_POP_S; age += 0.01) { const v = hitPopScale(age, 1); expect(v).toBeLessThan(prev); expect(v).toBeGreaterThanOrEqual(1); prev = v; }
    expect(hitPopScale(HIT_POP_S, 1)).toBe(1);
    expect(hitFlash(HIT_POP_S + 1, 1)).toBe(0);
  });
  it('ignores hits that have not happened and bad input', () => {
    for (const age of [-0.1, -99, NaN, Infinity]) { expect(hitPopScale(age, 1)).toBe(1); expect(hitFlash(age, 1)).toBe(0); }
  });
  it('is still under reduced motion, with a moving baseline', () => {
    expect(hitPopScale(0, 1)).toBeGreaterThan(1); // baseline: the effect exists at full motion
    expect(hitPopScale(0, 0)).toBe(1);
    expect(hitFlash(0, 0)).toBe(0);
    expect(hurtKick(20, 1)).toBeLessThan(0);
    expect(hurtKick(20, 0)).toBeCloseTo(0, 9);
  });
  it('kicks harder for bigger hits, bounded, and not for tiny losses', () => {
    expect(hurtKick(0.4, 1)).toBe(0);
    expect(hurtKick(30, 1)).toBeLessThan(hurtKick(5, 1));
    expect(hurtKick(1e6, 1)).toBe(hurtKick(30, 1));
    expect(hurtKick(NaN, 1)).toBe(0);
  });
  it('the biggest kick squashes the craft modestly and recovers', () => {
    const spring = createSpring(); spring.impulse(hurtKick(100, 1));
    let low = 1;
    for (let i = 0; i < 120; i++) low = Math.min(low, spring.step(1 / 60));
    expect(low).toBeLessThan(0.97); expect(low).toBeGreaterThan(0.6);
    expect(spring.value).toBeCloseTo(1, 2);
  });
});
