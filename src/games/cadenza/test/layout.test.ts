import { describe, expect, it } from 'vitest';
import { layout, type Box } from '../render/layout';

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('Cadenza layout keeps the HUD above the shell HUD', () => {
  for (const [W, H, inset] of [[1180, 820, 150], [820, 1180, 170], [1366, 1024, 120], [600, 500, 140], [1920, 1080, 0]] as const) {
    it(`${W}×${H}, inset ${inset}`, () => {
      const L = layout(W, H, inset);
      for (const [name, b] of Object.entries(L)) {
        if (typeof b !== 'object') continue;
        expect(b.w, `${name} width`).toBeGreaterThan(0);
        expect(b.h, `${name} height`).toBeGreaterThan(0);
        expect(b.y + b.h, name).toBeLessThanOrEqual(H - inset + 1e-6);
        expect(b.x, name).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, name).toBeLessThanOrEqual(W + 1e-6);
      }
      expect(L.UH).toBe(H - inset);
      // Milestone popups never collide with score, song, or shield.
      expect(overlaps(L.pop, L.score), 'pop vs score').toBe(false);
      expect(overlaps(L.pop, L.song), 'pop vs song').toBe(false);
      expect(overlaps(L.pop, L.shield), 'pop vs shield').toBe(false);
      // On tablet viewports (landscape and portrait), recap stays clear of callout and zone.
      if (W >= 720) {
        expect(overlaps(L.recap, L.callout), 'recap vs callout').toBe(false);
        expect(overlaps(L.recap, L.zone), 'recap vs zone').toBe(false);
      }
    });
  }
});
