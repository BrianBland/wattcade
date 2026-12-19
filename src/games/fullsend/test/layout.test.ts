import { describe, expect, it } from 'vitest';
import { cardBox, layout } from '../render/layout';

describe('layout keeps foreground above the HUD', () => {
  for (const [W, H, inset] of [[1024, 768, 120], [768, 1024, 160], [1366, 1024, 90], [390, 844, 180], [800, 360, 100]] as const) {
    it(`${W}x${H} inset ${inset}`, () => {
      const L = layout(W, H, inset);
      const limit = H - inset;
      for (const b of [L.banner, L.meter, L.speed, L.status, L.stamp, L.menu, L.tip]) {
        expect(b.y + b.h).toBeLessThanOrEqual(limit);
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w).toBeLessThanOrEqual(W);
      }
      for (const rows of [5, 8]) { // the end-of-tour card, with every row inside it
        const c = cardBox(L, W, rows);
        expect(c.y + c.h).toBeLessThanOrEqual(limit);
        expect(c.y + c.headH + c.rowH * rows).toBeLessThanOrEqual(c.y + c.h);
        expect(c.x).toBeGreaterThanOrEqual(0); expect(c.x + c.w).toBeLessThanOrEqual(W);
      }
      // the rider stands on the road with room for the bike above the HUD
      expect(L.roadY).toBeLessThan(limit - 20);
    });
  }
});

describe('landing call-out anchors above the zoomed rider', () => {
  it('clears the sprite top at every zoom and stays above the HUD', async () => {
    const { callAnchorY, RIDER_SPRITE_H } = await import('../render/layout');
    for (const [W, H, inset] of [[1024, 768, 120], [390, 844, 180], [800, 360, 100]] as const) {
      const L = layout(W, H, inset), dpr = 2, px = 4;
      for (const z of [1, 1.2, 1.4]) {
        const camS = px * z, riderBufY = 120, camY = L.roadY * dpr - riderBufY * camS; // camera puts the ground point on the road
        const spriteTop = (camY + (riderBufY - RIDER_SPRITE_H) * camS) / dpr;
        const size = 20, y = callAnchorY({ camY, camS, dpr, riderBufY, UH: L.UH, top: L.banner.y, size });
        expect(y + size * 0.6).toBeLessThanOrEqual(H - inset);
        if (spriteTop - L.banner.y > size * 2) expect(y + size * 0.6).toBeLessThanOrEqual(spriteTop); // positive: clear of the rider
        expect(y).toBeGreaterThanOrEqual(L.banner.y);
      }
      // a rider dropped off the bottom of the frame still keeps the call above the HUD
      const y = callAnchorY({ camY: 0, camS: 4, dpr: 2, riderBufY: 10_000, UH: L.UH, top: L.banner.y, size: 20 });
      expect(y + 12).toBeLessThanOrEqual(H - inset);
    }
  });
  it('tags under the rider follow the zoomed ground point and stay above the HUD', async () => {
    const { callBelowY } = await import('../render/layout');
    for (const [W, H, inset] of [[1024, 768, 120], [390, 844, 180], [800, 360, 100]] as const) {
      const L = layout(W, H, inset), dpr = 2, px = 4;
      for (const z of [1, 1.2, 1.4]) {
        const camS = px * z, riderBufY = 120, camY = L.roadY * dpr - riderBufY * camS - 60 * dpr; // ground point 60 px above the road
        const ground = (camY + riderBufY * camS) / dpr, size = 16;
        const y = callBelowY({ camY, camS, dpr, riderBufY, UH: L.UH, top: L.banner.y, size });
        expect(y + size * 0.6).toBeLessThanOrEqual(H - inset);
        if (L.UH - ground > size * 3) expect(y - size * 0.6).toBeGreaterThanOrEqual(ground); // positive: under the rider
      }
      const y = callBelowY({ camY: 0, camS: 4, dpr: 2, riderBufY: 10_000, UH: L.UH, top: L.banner.y, size: 16 });
      expect(y + 10).toBeLessThanOrEqual(H - inset);
    }
  });
});
