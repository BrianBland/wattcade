import { describe, expect, it } from 'vitest';
import { podGeo } from '../render3d/kit';

describe('podGeo', () => {
  it('winds its faces outward, so a body segment does not render inside out', () => {
    const g = podGeo({ L: 1, W: 0.3, Ht: 0.25, Hb: 0.2, seed: 1 }, 16, 8);
    const p = g.attributes.position, n = g.attributes.normal;
    let inward = 0;
    for (let i = 0; i < p.count; i++) if (p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i) < -1e-4) inward++;
    expect(inward).toBe(0);
  });
});
