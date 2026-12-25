import { describe, expect, it } from 'vitest';
import { CRAFT_KINDS, craftGeometry, SCALE } from './craft';
import { LW } from './path';

describe('craftGeometry', () => {
  for (const kind of CRAFT_KINDS) {
    it(`${kind}: narrower than one lane, fins and trail tips included`, () => {
      const g = craftGeometry(kind);
      g.hull.computeBoundingBox();
      const b = g.hull.boundingBox!;
      expect((b.max.x - b.min.x) * SCALE).toBeLessThan(LW * 0.75);
      expect(g.tipX * SCALE * 2).toBeLessThan(LW * 0.75);
    });
  }
});
