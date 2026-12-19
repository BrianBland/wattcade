import { describe, expect, it } from 'vitest';
import { calmMotion, callPop, CALL_POP_GAIN, CALL_POP_S, landSquash, SQUASH_FLOOR, SQUASH_MIN_IMPACT } from '../render/feel';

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
  it('call-outs pop in big and settle to exactly 1', () => {
    expect(callPop(0)).toBeCloseTo(1 + CALL_POP_GAIN, 6);
    let prev = callPop(0);
    for (let a = 0.02; a < CALL_POP_S; a += 0.02) { const v = callPop(a); expect(v).toBeLessThan(prev); expect(v).toBeGreaterThan(1); prev = v; }
    expect(callPop(CALL_POP_S)).toBe(1);
    expect(callPop(1)).toBe(1);
    expect(callPop(-0.1)).toBe(1);
    expect(callPop(NaN)).toBe(1);
  });
});

describe('shake trauma', () => {
  it('maps a jolt in px back through trauma² and caps at full trauma', async () => {
    const { shakeTrauma, SHAKE_MAX, HITSTOP_S } = await import('../render/feel');
    for (const amp of [0.8, 2.5, 6, 9]) expect(SHAKE_MAX * shakeTrauma(amp) ** 2).toBeCloseTo(amp, 6);
    expect(shakeTrauma(0)).toBe(0); expect(shakeTrauma(NaN)).toBe(0); expect(shakeTrauma(1e6)).toBe(1);
    expect(shakeTrauma(2.5)).toBeLessThan(shakeTrauma(9)); // positive baseline: bigger hits shake harder
    expect(HITSTOP_S).toBeGreaterThanOrEqual(0.04); expect(HITSTOP_S).toBeLessThanOrEqual(0.06);
  });
});

describe('takeoff stretch and catch pop', () => {
  it('stretch beats the pop, both stay a gentle stretch', async () => {
    const { TAKEOFF_STRETCH, CATCH_POP } = await import('../render/feel');
    expect(TAKEOFF_STRETCH).toBeGreaterThan(CATCH_POP); expect(CATCH_POP).toBeGreaterThan(1);
    expect(TAKEOFF_STRETCH).toBeLessThanOrEqual(1.2);
  });
});
