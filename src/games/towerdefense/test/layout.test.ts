import { describe, expect, it } from 'vitest';
import { BOSS_CARD_SLAM, bossCard, fieldClearsHud, layout, layoutStillFits, type Box } from '../render/layout';
import { radialLayout } from '../render/construction';
import { fieldRect } from '../render/fieldView';
import { BASE_X, BASE_Y } from '../sim/defs';
import { TURRET_R } from '../sim/road';
import type { Insets } from '../../../contracts';

const bottom = (b: Box) => b.y + b.h;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('Dynamo Defense layout vs HUD inset', () => {
  const sizes: Array<[number, number]> = [[1180, 820], [1366, 1024], [1024, 768], [820, 1180], [390, 844], [844, 390], [1920, 1080]];
  for (const [W, H] of sizes) for (const inset of [0, 90, 160]) for (const hudControls of [false, true]) {
    it(`${W}x${H} inset ${inset} HUD controls ${hudControls}: nothing foreground under the HUD`, () => {
      const L = layout(W, H, inset, hudControls);
      const limit = H - inset + 0.5;
      const field = fieldRect(L.field);
      for (const [name, b] of Object.entries({ field, area: L.area, status: L.status, ride: L.ride, current: L.current, bossBar: L.bossBar, workshop: L.workshop, garage: L.garage, brood: L.brood, ...(L.objective ? { objective: L.objective } : {}), ...(!hudControls ? { construct: L.dock.construct, workshopButton: L.dock.workshop, ...Object.fromEntries(L.dock.actions.map((b, i) => [`action${i}`, b])) } : {}) })) {
        expect(bottom(b), name).toBeLessThanOrEqual(limit);
        expect(b.y, name).toBeGreaterThanOrEqual(0);
        expect(b.x, name).toBeGreaterThanOrEqual(0);
        expect(b.x + b.w, name).toBeLessThanOrEqual(W + 0.5);
      }
      expect(bottom(field), 'field, turret apron included, above bottom cockpit').toBeLessThanOrEqual(L.current.y + 0.5);
      expect(L.banner.y).toBeLessThan(limit);
      for (const a of hudControls ? [] : L.dock.actions) { expect(a.h).toBeGreaterThanOrEqual(44); expect(overlaps(field, a)).toBe(false); }
      for (const p of [{ x: 0, y: 0 }, { x: W, y: H }, { x: W / 2, y: H / 2 }]) {
        for (const count of [2, 3, 4]) {
          for (const detail of [false, true]) {
          const r = radialLayout(W, L.UH, p, count, detail);
          for (const b of [r.body, ...r.options, r.close, ...(r.detail ? [r.detail] : [])]) {
            expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0);
            expect(b.x + b.w).toBeLessThanOrEqual(W); expect(bottom(b)).toBeLessThanOrEqual(H - inset);
          }
          for (const b of [...r.options, r.close]) expect(b.h).toBeGreaterThanOrEqual(44);
          if (count === 4) { // the four towers form a 2x2 grid: two rows, two columns
            expect(new Set(r.options.map((o) => o.y)).size).toBe(2); expect(new Set(r.options.map((o) => o.x)).size).toBe(2);
          }
          if (r.detail) for (const o of [...r.options, r.close]) expect(overlaps(r.detail, o), 'stars strip clear of the buttons').toBe(false);
          }
        }
      }
      expect(L.brood.y + L.brood.h, 'announcement above bottom cockpit').toBeLessThanOrEqual(L.current.y);
      for (const b of [L.status, L.ride, L.current, ...(L.objective ? [L.objective] : []), ...(!hudControls ? [L.dock.construct, ...L.dock.actions] : [])]) {
        expect(overlaps(field, b), 'map does not overlap HUD').toBe(false);
        expect(overlaps(L.brood, b), 'announcement does not overlap HUD').toBe(false);
      }
      expect(overlaps(L.status, L.ride)).toBe(false);
      expect(overlaps(L.status, L.current)).toBe(false);
      expect(overlaps(L.ride, L.current)).toBe(false);
      expect(overlaps(L.bossBar, L.status)).toBe(false);
      expect(overlaps(L.bossBar, L.ride)).toBe(false);
      expect(overlaps(L.bossBar, L.current)).toBe(false);
    });
  }
  it('landscape iPad uses full-width play area between floating top pills and centered unified cockpit', () => {
    const L = layout(1180, 820, 0, false);
    expect(L.wide && L.column && L.field.turned).toBe(true);
    expect(L.objective).toBeNull();
    expect(L.status.y).toBe(L.ride.y);
    expect(L.status.h).toBe(L.ride.h);
    expect(L.ride.x + L.ride.w).toBeLessThanOrEqual(1180 - 75); // clears 55px minimal-chrome corner Menu button + gap
    expect(L.current.w).toBeLessThanOrEqual(1000);
    expect(Math.abs((L.current.x + L.current.w / 2) - 590)).toBeLessThanOrEqual(1);
    expect(L.area.y).toBeGreaterThanOrEqual(bottom(L.status));
    expect(bottom(L.area)).toBeLessThanOrEqual(L.current.y);
    expect(L.field.k).toBeGreaterThan(7.5); // full-width battlefield without sidebar squeeze
    expect(L.bossBar.y).toBe(L.status.y); // nestled cleanly between status and ride pills
    // portrait iPad keeps unified cockpit in a single horizontal bar and un-turns the field
    const P = layout(820, 1180, 0, false);
    expect(P.field.turned).toBe(false);
    expect(P.column).toBe(true);
    expect(P.field.y + (BASE_Y + TURRET_R) * P.field.k).toBeCloseTo(fieldRect(P.field).y + fieldRect(P.field).h);
    expect(BASE_X).toBe(40);
    // narrow phone portrait stacks the cockpit into two rows
    const phone = layout(390, 844, 0, false);
    expect(phone.column).toBe(false);
    expect(phone.current.h).toBeGreaterThanOrEqual(116);
    // workshop popover clears the centered pad so the rider can inspect the pad and its range ring
    const ws = radialLayout(1180, L.UH, { x: 700, y: L.UH / 2 }, 4, false);
    const padInside = 700 >= ws.body.x && 700 <= ws.body.x + ws.body.w && L.UH / 2 >= ws.body.y && L.UH / 2 <= ws.body.y + ws.body.h;
    expect(padInside).toBe(false);
  });
  it('centers the bottom cockpit above UH and places top pills across tablet landscape sizes', () => {
    for (const [W, H] of [[1180, 820], [1366, 1024], [1024, 768]]) for (const inset of [0, 90, 160]) {
      const L = layout(W, H, inset, false);
      expect(L.status.y).toBe(L.ride.y);
      expect(bottom(L.current)).toBeLessThan(L.UH);
      expect(bottom(fieldRect(L.field))).toBeLessThanOrEqual(L.current.y);
      expect(overlaps(L.status, L.ride)).toBe(false);
      expect(overlaps(L.status, L.current)).toBe(false);
    }
  });
  it('uses the empty strip above a compact HUD without changing legacy inset layout', () => {
    const legacy = layout(820, 1180, 188, true);
    const inset: Insets = { top: 0, right: 0, left: 0, bottom: 188, occlusions: [{ x: 8, y: 1075, w: 804, h: 101 }] };
    const shaped = layout(820, 1180, inset, true);
    expect(shaped.UH - legacy.UH).toBe(83);
    expect(shaped.field.k).toBeGreaterThan(legacy.field.k);
    expect(fieldClearsHud(shaped.field, inset.occlusions!)).toBe(true);
    expect(layout(820, 1180, { ...inset, occlusions: undefined }, true)).toEqual(legacy);
  });
  it('uses short compact chrome on phone landscape while keeping the turned road clear', () => {
    const L = layout(844, 390, 0, false);
    expect(L.column).toBe(true);
    expect(L.short).toBe(true);
    expect(L.objective).toBeNull();
    expect(L.field.k).toBeGreaterThan(2.9);
    const minimum = layout(844, 390, 150, false);
    expect(minimum.column).toBe(true);
    expect(bottom(minimum.current)).toBeLessThan(minimum.UH);
  });
  for (const [W, H] of sizes) it(`${W}x${H}: protects combat sprites and menus around tall hoods`, () => {
    const h = Math.min(188, H * .3), side = Math.min(160, W * .2);
    const inset: Insets = { top: 0, right: 0, left: 0, bottom: h, occlusions: [
      { x: 4, y: H - h, w: side, h }, { x: side + 10, y: H - h + 75, w: W - 2 * side - 20, h: h - 79 },
      { x: W - side - 4, y: H - h, w: side, h },
    ] };
    const L = layout(W, H, inset, true);
    expect(L.field.k).toBeGreaterThanOrEqual(layout(W, H, h, true).field.k);
    expect(fieldClearsHud(L.field, inset.occlusions!)).toBe(true);
    for (const b of [L.status, L.ride, L.current, L.garage, L.workshop, L.brood]) {
      expect(inset.occlusions!.some(hood => overlaps(b, hood))).toBe(false);
    }
  });
});

describe('Dynamo Defense boss name card', () => {
  const sizes: Array<[number, number]> = [[1180, 820], [1366, 1024], [1024, 768], [820, 1180], [390, 844], [844, 390], [1920, 1080]];
  for (const [W, H] of sizes) for (const inset of [0, 90]) it(`${W}x${H} inset ${inset}: card stays over the play area, clear of top pills and bottom cockpit`, () => {
    const L = layout(W, H, inset, true);
    for (const [titleW, subW] of [[300, 200], [900, 700], [2000, 1200]]) {
      const c = bossCard(L, titleW, subW);
      const half = Math.max(titleW, subW) * BOSS_CARD_SLAM * c.fit / 2;
      expect(c.x - half).toBeGreaterThanOrEqual(L.banner.x - L.banner.w / 2);
      expect(c.x + half).toBeLessThanOrEqual(L.banner.x + L.banner.w / 2);
      expect(c.y).toBeGreaterThanOrEqual(bottom(L.status));
      expect(c.y).toBeLessThanOrEqual(L.current.y);
      expect(c.y).toBeLessThan(H - inset);
    }
  });
});

describe('Dynamo Defense layout while the build menu changes the HUD', () => {
  // In play the touch weapon keys stand above the bottom band; the build menu hides them.
  const W = 820, H = 1180, band = { x: 8, y: 1075, w: 804, h: 101 };
  const play: Insets = { top: 0, right: 0, left: 0, bottom: 230, occlusions: [band, { x: 600, y: 950, w: 212, h: 120 }] };
  const menu: Insets = { top: 0, right: 0, left: 0, bottom: 105, occlusions: [band] };
  it('a fresh layout for the menu HUD would move the field, so the renderer keeps the in-play one', () => {
    const inPlay = layout(W, H, play, true), forMenu = layout(W, H, menu, true);
    expect(forMenu.field).not.toEqual(inPlay.field);
    expect(layoutStillFits(inPlay, W, H, menu)).toBe(true);
    expect(fieldClearsHud(inPlay.field, menu.occlusions!)).toBe(true);
  });
  it('a taller HUD or one over the combat sprites re-lays the field', () => {
    const inPlay = layout(W, H, menu, true);
    expect(layoutStillFits(inPlay, W, H, play)).toBe(false);
    expect(layoutStillFits(inPlay, W, H, 300)).toBe(false);
    const c = fieldRect(inPlay.field);
    expect(layoutStillFits(inPlay, W, H, { ...menu, occlusions: [band, { x: c.x + c.w / 2 - 40, y: c.y + c.h - 60, w: 80, h: 60 }] })).toBe(false);
  });
});
