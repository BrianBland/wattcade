import { describe, expect, it } from 'vitest';
import { hangarLayout, layout, type Box } from '../render/layout';

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

describe('Squadron foreground fits actual shell insets', () => {
  for (const [w, h, bottom] of [[1180, 820, 150], [820, 1180, 150], [390, 844, 160], [800, 600, 100], [320, 300, 180]]) {
    it(`${w}x${h}`, () => {
      const l = layout(w, h, { top: 12, right: 10, bottom, left: 10 });
      expect(l.safe.y + l.safe.h).toBeLessThanOrEqual(h - bottom);
      expect(l.field.y + l.field.h + l.footer).toBeLessThanOrEqual(h - bottom);
      expect(l.field.x + l.field.w).toBeLessThanOrEqual(w - 10);
      expect(l.field.h).toBeGreaterThanOrEqual(0);
    });
  }
});

describe('Hangar panel and 3D craft showcase stay clear of insets and each other', () => {
  it('detects overlapping boxes as a positive baseline', () => {
    expect(overlaps({ x: 0, y: 0, w: 100, h: 100 }, { x: 50, y: 50, w: 100, h: 100 })).toBe(true);
    expect(overlaps({ x: 0, y: 0, w: 100, h: 100 }, { x: 110, y: 0, w: 100, h: 100 })).toBe(false);
  });
  for (const [label, w, h, bottom, expectWide] of [
    ['iPad landscape', 1180, 820, 92, true],
    ['iPad landscape tall HUD', 1180, 820, 150, true],
    ['iPad portrait', 820, 1180, 92, false],
    ['iPad portrait tall HUD', 820, 1180, 150, false],
  ] as const) {
    it(label, () => {
      const hl = hangarLayout(w, h, { top: 0, right: 0, bottom, left: 0 });
      expect(hl.wide).toBe(expectWide);
      expect(hl.panel.y + hl.panel.h).toBeLessThanOrEqual(h - bottom);
      expect(hl.showcase.y + hl.showcase.h).toBeLessThanOrEqual(h - bottom);
      expect(hl.showcase.w).toBeGreaterThan(200);
      expect(hl.showcase.h).toBeGreaterThan(200);
      expect(overlaps(hl.panel, hl.showcase)).toBe(false);
      // Landscape places showcase to the right of the panel; portrait places it below.
      if (expectWide) {
        expect(hl.showcase.x).toBeGreaterThanOrEqual(hl.panel.x + hl.panel.w);
        expect(hl.showcaseAnchor[0]).toBeGreaterThan(30);
      } else {
        expect(hl.showcase.y).toBeGreaterThanOrEqual(hl.panel.y + hl.panel.h);
        expect(hl.showcaseAnchor[2]).toBeGreaterThan(40);
      }
    });
  }
});
