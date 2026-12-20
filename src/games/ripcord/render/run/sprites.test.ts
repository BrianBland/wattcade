import { describe, expect, it } from 'vitest';
import { fineSize, fineView, fineOn } from './sprites';
import { stageSize, viewOf } from '../paint/stage';
import { FINE_SPRITES } from './tune';

describe('fine sprite layer (v6 seam)', () => {
  it('is one CSS px per fine px and k fine px per stage px', () => {
    const s = stageSize(1180, 820, 2, 92);
    const f = fineSize(s);
    expect(f.k).toBe(2);
    expect(f.w).toBeGreaterThanOrEqual(1180);
    expect(f.h).toBeGreaterThanOrEqual(820);
  });
  it('maps the world k× the stage, from a whole-pixel origin (no crawl against the level)', () => {
    const s = stageSize(1180, 820, 2, 92);
    for (const cam of [{ x: 0, y: 0, zoom: 82 }, { x: 123.4567, y: 2.71, zoom: 82 }, { x: -9.99, y: -1.3, zoom: 90 }]) {
      const v = viewOf(s, cam);
      const f = fineView(v, 2);
      expect(Number.isInteger(f.ox) && Number.isInteger(f.oy)).toBe(true);
      expect(f.u).toBeCloseTo(v.u * 2);
      for (const [x, y] of [[cam.x, cam.y], [cam.x + 3.3, cam.y - 1.1]]) {
        const [sx, sy] = v.toScreen(x, y);
        const [fx, fy] = f.toScreen(x, y);
        expect(fx).toBeCloseTo(sx * 2, 9);
        expect(fy).toBeCloseTo(sy * 2, 9);
      }
    }
  });
  it('follows the tune flag unless the session overrides it', () => {
    const gl = globalThis as { __ripcordFine?: boolean };
    expect(fineOn()).toBe(FINE_SPRITES);
    gl.__ripcordFine = !FINE_SPRITES;
    expect(fineOn()).toBe(!FINE_SPRITES);
    delete gl.__ripcordFine;
  });
});
