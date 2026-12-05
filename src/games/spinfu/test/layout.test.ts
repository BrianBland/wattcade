import { describe, expect, it } from 'vitest';
import { NO_INSETS, type Insets } from '../../../contracts';
import { computeLayout } from '../render/layout';

describe('Spin-Fu layout honors HUD insets', () => {
  const cases: Array<{ name: string; w: number; h: number; insets: Insets }> = [
    { name: 'no insets desktop', w: 1280, h: 720, insets: NO_INSETS },
    { name: 'iPad landscape with bottom HUD', w: 1024, h: 768, insets: { top: 0, right: 0, bottom: 130, left: 0 } },
    { name: 'iPad portrait with large HUD', w: 768, h: 1024, insets: { top: 24, right: 16, bottom: 160, left: 16 } },
    { name: 'compact viewport', w: 640, h: 480, insets: { top: 10, right: 10, bottom: 120, left: 10 } },
  ];

  for (const c of cases) {
    it(`keeps all foreground HUD boxes inside safe area (${c.name})`, () => {
      const lay = computeLayout(c.w, c.h, c.insets);
      const maxBottom = c.h - c.insets.bottom;
      const maxRight = c.w - c.insets.right;

      for (const box of [lay.header, lay.banner, lay.waveBar, lay.combo]) {
        expect(box.y).toBeGreaterThanOrEqual(c.insets.top);
        expect(box.y + box.h).toBeLessThanOrEqual(maxBottom);
        expect(box.x).toBeGreaterThanOrEqual(c.insets.left);
        expect(box.x + box.w).toBeLessThanOrEqual(maxRight);
      }
    });
  }
});
