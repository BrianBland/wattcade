// Railgun scorch marks: they cool like the test page's holes and only bosses wear them.
import { describe, expect, it } from 'vitest';
import { SCORCHED, scorchHeat } from '../render3d/scorchMath';
import { speciesOf } from '../render3d/track';

describe('rail scorches', () => {
  it('cool from white-hot to cauterized in about six seconds', () => {
    expect(scorchHeat(0)).toBe(1);
    expect(scorchHeat(3)).toBeGreaterThan(0.4);
    expect(scorchHeat(3)).toBeLessThan(0.6);
    expect(scorchHeat(6)).toBe(0);
    expect(scorchHeat(30)).toBe(0);
  });
  it('mark every boss form and no ordinary alien', () => {
    for (const el of ['purple', 'red', 'blue']) expect(SCORCHED.has(speciesOf('boss', el))).toBe(true);
    for (const k of ['mini', 'dart', 'brute', 'charger', 'armor', 'carrier', 'prism']) expect(SCORCHED.has(speciesOf(k, 'purple'))).toBe(false);
  });
});
