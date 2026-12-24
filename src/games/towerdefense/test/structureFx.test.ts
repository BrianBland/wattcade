import { describe, it, expect } from 'vitest';
import { damageState, pipFlash } from '../render/structureFx';

describe('level pips', () => {
  it('the new pip flashes briefly', () => {
    expect(pipFlash(0)).toBe(1); expect(pipFlash(0.45)).toBeCloseTo(0.5); expect(pipFlash(1)).toBe(0);
  });
});

describe('base damage states', () => {
  it('escalate with lost HP', () => {
    expect(damageState(1)).toEqual({ sparks: false, steam: false, lights: false, stage: 0 });
    expect(damageState(0.7)).toMatchObject({ sparks: true, steam: false, stage: 0 });
    expect(damageState(0.4)).toMatchObject({ sparks: true, steam: true, lights: false, stage: 1 });
    expect(damageState(0.2)).toMatchObject({ sparks: true, steam: true, lights: true, stage: 2 });
  });
});
