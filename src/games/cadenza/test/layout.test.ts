import { describe, expect, it } from 'vitest';
import { layout } from '../render/layout';

describe('Cadenza layout keeps the HUD above the shell HUD', () => {
  for (const [W, H, inset] of [[1180, 820, 150], [820, 1180, 170], [1366, 1024, 120], [600, 500, 140], [1920, 1080, 0]] as const) {
    it(`${W}×${H}, inset ${inset}`, () => {
      const L = layout(W, H, inset);
      for (const [name, b] of Object.entries(L)) {
        if (typeof b !== 'object') continue;
        expect(b.y + b.h, name).toBeLessThanOrEqual(H - inset + 1e-6);
        expect(b.x, name).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, name).toBeLessThanOrEqual(W + 1e-6);
      }
      expect(L.UH).toBe(H - inset);
    });
  }
});

describe('Cadenza layout with the shell bar hidden', () => {
  it('lifts the launch meter over the corner Menu button only where they meet', async () => {
    const { cornerLift } = await import('../../kit/hudCorner');
    for (const [W, H, meets] of [[1180, 820, false], [390, 844, true], [500, 700, true]] as const) {
      const menu = { x: W - 52, y: H - 52, w: 44, h: 52 };
      const insets = { top: 0, left: 0, right: 0, bottom: 0, occlusions: [menu] };
      const base = layout(W, H, 0), L = layout(W, H, 0, (x, w) => cornerLift(insets, H, x, w));
      expect(L.launch.y < base.launch.y, `${W}x${H}`).toBe(meets);
      const overlapsX = L.launch.x + L.launch.w > menu.x;
      if (overlapsX) expect(L.launch.y + L.launch.h).toBeLessThanOrEqual(menu.y);
    }
  });
});
