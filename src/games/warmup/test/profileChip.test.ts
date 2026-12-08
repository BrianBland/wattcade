import { describe, expect, it } from 'vitest';
import { CHIP_DOT_R, CHIP_GAP, CHIP_PAD, CHIP_W, profileChipPlan, profileChipPlot, type ChipLine } from '../render/profileChip';

/** Fixed advance, in CSS px per character. The known failing pair uses a real 11px measure instead. */
const advance = (px: number) => (text: string) => text.length * px;

function box(line: ChipLine, measure: (text: string) => number) {
  const w = Math.min(measure(line.text), line.maxWidth ?? Infinity);
  const x = line.align === 'right' ? line.x - w : line.x;
  return { x0: x, x1: x + w, y: line.y };
}

describe('profileChipPlan', () => {
  it('keeps a short pair on one line with the gap left of the right string', () => {
    const left = '0.00 mi · ▲0 ft', right = 'Desert in 800 ft';
    const measure = advance(5.5); // both fit 230 with an 8px gap (15*5.5 + 8 + 16*5.5 = 178.5 < 214)
    const plan = profileChipPlan(left, right, CHIP_W, CHIP_PAD, measure);
    expect(plan.lines).toBe(1);
    expect(plan.height).toBe(56);
    expect(plan.left.y).toBe(plan.right.y);
    const L = box(plan.left, measure), R = box(plan.right, measure);
    expect(L.x1 + CHIP_GAP).toBeLessThanOrEqual(R.x0);
    expect(L.x0).toBeGreaterThanOrEqual(CHIP_PAD);
    expect(R.x1).toBeLessThanOrEqual(CHIP_W - CHIP_PAD);
  });

  it('splits the known overlapping pair onto two baselines', () => {
    // 11px system-ui: "0.00 mi · ▲0 ft" ≈ 92, "Marsh Boardwalk in 3910 ft" ≈ 158, panel 230, pad 8.
    const left = '0.00 mi · ▲0 ft', right = 'Marsh Boardwalk in 3910 ft';
    const widths: Record<string, number> = { [left]: 92, [right]: 158 };
    const measure = (text: string) => widths[text] ?? text.length * 7;
    const plan = profileChipPlan(left, right, 230, 8, measure);
    expect(plan.lines).toBe(2);
    expect(plan.left.y).not.toBe(plan.right.y);
    expect(plan.height).toBeGreaterThan(56);
    const L = box(plan.left, measure), R = box(plan.right, measure);
    expect(L.x1).toBeLessThanOrEqual(230 - 8);
    expect(R.x1).toBeLessThanOrEqual(230 - 8);
    expect(L.x0).toBeGreaterThanOrEqual(8);
    expect(R.x0).toBeGreaterThanOrEqual(8);
  });

  it('never shares a baseline when both strings are long', () => {
    const left = '12.40 mi · ▲1840 ft';
    const rights = ['Marsh Boardwalk in 3910 ft', 'Autumn Woodland in 900 ft', 'Under the Sea in 1200 ft', 'Desert Canyon in 50 ft'];
    const measure = advance(7.4);
    for (const right of rights) {
      const plan = profileChipPlan(left, right, CHIP_W, CHIP_PAD, measure);
      expect(plan.lines).toBe(2);
      expect(plan.left.y).not.toBe(plan.right.y);
      const L = box(plan.left, measure), R = box(plan.right, measure);
      expect(L.x1).toBeLessThanOrEqual(CHIP_W - CHIP_PAD + 0.01);
      expect(R.x1).toBeLessThanOrEqual(CHIP_W - CHIP_PAD + 0.01);
    }
  });

  it('marks a string wider than the panel for clip', () => {
    const left = '0.00 mi · ▲0 ft';
    const right = 'Marsh Boardwalk in 99990 ft and then some more road';
    const measure = advance(8);
    const plan = profileChipPlan(left, right, CHIP_W, CHIP_PAD, measure);
    expect(plan.lines).toBe(2);
    expect(plan.right.maxWidth).toBe(CHIP_W - CHIP_PAD * 2);
    expect(plan.right.text.endsWith('…')).toBe(true);
    expect(measure(plan.right.text)).toBeLessThanOrEqual(CHIP_W - CHIP_PAD * 2);
    expect(plan.right.align).toBe('left');
  });
});

describe('profileChipPlot', () => {
  it('keeps summit bars and the rider dot strictly below header text for both 1-line and 2-line layouts', () => {
    const oneLine = profileChipPlan('0.44 mi · ▲20 ft', 'Seaside in 1600 ft', CHIP_W, CHIP_PAD, advance(5.5));
    const twoLine = profileChipPlan('0.44 mi · ▲20 ft', 'Marsh Boardwalk in 3910 ft', CHIP_W, CHIP_PAD, advance(7));
    expect(oneLine.lines).toBe(1);
    expect(twoLine.lines).toBe(2);

    for (const plan of [oneLine, twoLine]) {
      const plot = profileChipPlot(plan, 1180, 820, { top: 0, right: 0, bottom: 92, left: 0 });
      // Positive baseline: graph actually uses vertical range between valley and summit.
      const valleyY = plot.yForElev(0, 0, 20);
      const summitY = plot.yForElev(20, 0, 20);
      expect(valleyY).toBeGreaterThan(summitY);
      expect(valleyY - summitY).toBeGreaterThanOrEqual(20);
      // Even at the summit (and slightly overshot), bars and the rider dot never collide with header text.
      expect(summitY).toBeGreaterThanOrEqual(plot.plotTop);
      expect(plot.dotY(20, 0, 20) - CHIP_DOT_R).toBeGreaterThanOrEqual(plot.headerBottom + 2);
      expect(plot.dotY(25, 0, 20) - CHIP_DOT_R).toBeGreaterThanOrEqual(plot.headerBottom + 2);
      expect(valleyY).toBeLessThanOrEqual(plot.plotBottom);
    }
  });

  it('clears bottom and right HUD insets at both iPad landscape and portrait', () => {
    const plan = profileChipPlan('0.44 mi · ▲20 ft', 'Autumn Woodland in 3520 ft', CHIP_W, CHIP_PAD, advance(7));
    const insets = { top: 20, right: 16, bottom: 92, left: 16 };
    for (const [w, h] of [[1180, 820], [820, 1180]] as const) {
      const plot = profileChipPlot(plan, w, h, insets);
      expect(plot.y0 + plot.h).toBeLessThanOrEqual(h - insets.bottom);
      expect(plot.x0 + plot.w).toBeLessThanOrEqual(w - insets.right);
      expect(plot.x0).toBeGreaterThanOrEqual(insets.left);
      expect(plot.y0).toBeGreaterThanOrEqual(insets.top);
    }
  });

  it('places the upcoming biome marker inside the plot when within look-ahead and omits it when out of range', () => {
    const plan = profileChipPlan('0.23 mi · ▲6 ft', 'Seaside in 2700 ft', CHIP_W, CHIP_PAD, advance(5.5));
    const plot = profileChipPlot(plan, 1180, 820);
    const nearX = plot.biomeMarkerX(120, 150, 1500);
    const farX = plot.biomeMarkerX(1200, 150, 1500);
    expect(nearX).not.toBeNull();
    expect(farX).not.toBeNull();
    expect(nearX!).toBeGreaterThan(plot.plotLeft);
    expect(farX!).toBeGreaterThan(nearX!);
    expect(farX!).toBeLessThanOrEqual(plot.plotLeft + plot.plotW);
    expect(plot.biomeMarkerX(0, 150, 1500)).toBeNull();
    expect(plot.biomeMarkerX(1600, 150, 1500)).toBeNull();
  });
});
