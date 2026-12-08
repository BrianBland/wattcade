import { describe, expect, it } from 'vitest';
import { garageStage, geraldStage, layout, TICKER_H } from '../render/layout';

describe('hamster layout vs HUD inset', () => {
  const sizes: Array<[number, number, number]> = [[1180, 820, 92], [820, 1180, 92], [1180, 820, 150], [820, 1180, 150], [1366, 1024, 170], [1920, 1080, 150], [800, 600, 100]];
  for (const [W, H, inset] of sizes) {
    it(`keeps scene and panel above the HUD at ${W}x${H} (inset ${inset})`, () => {
      const { scene, panel, UH } = layout(W, H, inset);
      expect(UH).toBe(H - inset);
      for (const b of [scene, panel]) expect(b.y + b.h).toBeLessThanOrEqual(H - inset + 1e-6);
      expect(Math.max(scene.y + scene.h, panel.y + panel.h)).toBeCloseTo(UH);
    });
    it(`keeps Garage and Era wheels clear of shelves and the news ticker at ${W}x${H} (inset ${inset})`, () => {
      const { scene } = layout(W, H, inset);
      const tickerTop = scene.y + scene.h - TICKER_H;
      const gs = garageStage(scene);
      expect(gs.wheelR).toBeGreaterThan(20);
      expect(gs.wheelY - gs.wheelR * 1.12).toBeGreaterThanOrEqual(gs.shelfYs[1] + 13);
      expect(gs.wheelY + gs.wheelR * 1.12).toBeLessThanOrEqual(tickerTop);
      for (const era of [0, 2, 4] as const) {
        const gw = geraldStage(scene, era);
        expect(gw.r).toBeGreaterThan(20);
        expect(gw.y + gw.r * 1.12).toBeLessThanOrEqual(tickerTop);
      }
    });
  }
  it('is unchanged with no inset', () => {
    const { scene } = layout(1000, 600, 0);
    expect(scene.h).toBe(600);
  });
});
