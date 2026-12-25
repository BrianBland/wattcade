import { describe, expect, it } from 'vitest';
import { distanceToLine, FIELD_H, FIELD_W, PAD_R, ROAD, ROAD_HALF_WIDTH, ROAD_PADS, SHOULDER, TURRET, TURRET_R } from '../sim/road';

describe('single road layout', () => {
  it('keeps every pad clear of the road, the turret, the field edge and each other', () => {
    for (const [i, p] of ROAD_PADS.entries()) {
      expect(distanceToLine(p, ROAD), `pad ${i} vs road`).toBeGreaterThanOrEqual(ROAD_HALF_WIDTH + SHOULDER + PAD_R + 1);
      expect(Math.hypot(p.x - TURRET.x, p.y - TURRET.y), `pad ${i} vs turret`).toBeGreaterThanOrEqual(TURRET_R + PAD_R + 2);
      expect(p.x - PAD_R).toBeGreaterThanOrEqual(0); expect(p.x + PAD_R).toBeLessThanOrEqual(FIELD_W);
      expect(p.y + PAD_R).toBeLessThanOrEqual(FIELD_H);
      for (const q of ROAD_PADS.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(PAD_R * 2 + 4);
    }
  });
});
