import { describe, expect, it } from 'vitest';
import { BIOMES } from '../sim/terrain';
import { LOOKS } from '../render/biomes';
import { GATEWAYS } from '../render/gateway';
import { frogPose } from '../render/worldPolish';

describe('new destinations', () => {
  it('retains old numeric indices and lifetime achievement bit positions', () => {
    expect(BIOMES.slice(0, 8)).toEqual(['countryside', 'seaside', 'underwater', 'jungle', 'desert', 'volcano', 'snow', 'moon']);
    for (const id of BIOMES) { expect(LOOKS[id]).toBeDefined(); expect(GATEWAYS[id]).toBeDefined(); }
  });
  it('frogs land before rippling and never teleport between successive hops', () => {
    for (const seed of [0, 0.23, 0.7]) for (let t = 0; t < 25; t += 0.005) {
      const a = frogPose(t, seed), b = frogPose(t + 0.005, seed);
      expect(a.lift).toBeGreaterThanOrEqual(0); expect(a.lift).toBeLessThanOrEqual(7);
      expect(Math.abs(a.x - b.x)).toBeLessThan(0.07);
      if (a.ripple !== null) expect(a.lift).toBe(0);
    }
  });
});
