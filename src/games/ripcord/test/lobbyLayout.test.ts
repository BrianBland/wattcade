import { expect, it } from 'vitest';
import { lobbyLayout, lobbyTap } from '../render/lobby';
import { buildCardRect } from '../render/buildCard';

const SCREENS = [[1180, 820, 92], [820, 1180, 92], [640, 360, 120], [390, 844, 90], [1366, 1024, 140]] as const;
const FULL = { ride: 3, patron: 5, depth: 9, forge: 3 };

it('keeps every choice, the bounties, the start meter and the last card above the HUD, on a phone or an iPad', () => {
  for (const [w, h, b] of SCREENS) {
    for (const counts of [{ ride: 3 }, FULL]) {
      const l = lobbyLayout(w, h, { top: 0, left: 0, right: 0, bottom: b }, counts);
      const tiles = Object.values(l.rows).flat();
      expect(tiles.length).toBe(Object.values(counts).reduce((x, n) => x + n, 0));
      for (const r of [l.panel, ...tiles, l.bounties, l.meter]) {
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h).toBeLessThanOrEqual(h - b);
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
      }
      // No two choices share a pixel, and a tap on one is that one.
      for (const [row, list] of Object.entries(l.rows)) list.forEach((r, i) => expect(lobbyTap(l, r.x + r.w / 2, r.y + r.h / 2)).toEqual({ row, to: i }));
      expect(lobbyTap(l, l.meter.x + 5, l.meter.y + 5)).toEqual({ start: true });
      expect(lobbyTap(l, l.bounties.x + 5, l.bounties.y + 5)).toBeNull();
    }
    const c = buildCardRect(w, h, b);
    expect(c.y + c.h).toBeLessThanOrEqual(h - b);
    expect(c.x).toBeGreaterThanOrEqual(0);
  }
});

it('leaves the hero a third of a tall screen over the fullest panel, and half of a wide one beside it', () => {
  const tall = lobbyLayout(820, 1180, { top: 0, left: 0, right: 0, bottom: 92 }, FULL);
  expect(tall.panel.y).toBeGreaterThan(330);
  const wide = lobbyLayout(1180, 820, { top: 0, left: 0, right: 0, bottom: 92 }, FULL);
  expect(wide.panel.x).toBeGreaterThan(590);
});
