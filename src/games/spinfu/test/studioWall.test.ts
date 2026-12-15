import { describe, expect, it } from 'vitest';
import { AQUARIUM } from '../achievements';
import { module as spinfu } from '../index';
import type { Box } from '../render/layout';
import { backstageLayout, rideHighlights, studioWallLayout, WALL_CLASSES, wallState } from '../render/studioWallLayout';
import { computeLayout } from '../render/layout';
import { ROSTER } from '../sim/roster';
import type { SpinFuSave } from '../sim/types';

const inside = (b: Box, w: number, h: number) => {
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.w).toBeLessThanOrEqual(w + 0.01);
  expect(b.y + b.h).toBeLessThanOrEqual(h + 0.01);
  expect(b.w).toBeGreaterThan(0);
  expect(b.h).toBeGreaterThan(0);
};
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

const base: SpinFuSave = { v: 1, bestScore: 100, bestWaves: 4, bestCombo: 3, totalKos: 10, bossesDefeated: 0 };

describe('Studio Wall state', () => {
  it('has every act once, in weight-class rows, and all 16 catches', () => {
    const st = wallState(undefined);
    expect(st.acts).toHaveLength(ROSTER.length);
    expect(new Set(st.acts.map((a) => a.id)).size).toBe(ROSTER.length);
    expect(st.acts.map((a) => a.wc)).toEqual([...st.acts.map((a) => a.wc)].sort((a, b) => WALL_CLASSES.indexOf(a) - WALL_CLASSES.indexOf(b)));
    expect(st.catches.map((c) => c.id)).toEqual([...AQUARIUM]);
    expect(st.catches.filter((c) => c.rare).map((c) => c.id)).toEqual(['mystery_ufo', 'yellow_sub']);
    expect([st.s1, st.s2, st.caught]).toEqual([0, 0, 0]);
    expect(st.acts.every((a) => a.state === 'unseen')).toBe(true);
  });

  it('reads cleared, S once and S twice from the save', () => {
    const [a, b, c] = ROSTER;
    const st = wallState({ ...base, pairingsCleared: [a!.id, b!.id, c!.id], actsS: [b!.id, c!.id], actsS2: [c!.id], caughtSpecies: ['giant_boot', 'mystery_ufo', 'not_a_fish'] });
    const by = Object.fromEntries(st.acts.map((x) => [x.id, x.state]));
    expect([by[a!.id], by[b!.id], by[c!.id]]).toEqual(['cleared', 'S1', 'S2']);
    expect([st.s1, st.s2, st.caught]).toEqual([1, 1, 2]);
  });

  it('tolerates garbage saves', () => {
    expect(() => wallState({ actsS2: 'x', caughtSpecies: [1, null] })).not.toThrow();
    expect(wallState(null).caught).toBe(0);
  });
});

describe('Studio Wall layout', () => {
  // The detail page's canvas: phone portrait 402×714 and iPad 1180×820 viewports, minus the host heading and the HUD band.
  const cases = [
    { name: 'phone portrait (402×714 viewport)', w: 382, h: 470 },
    { name: 'phone study board', w: 402, h: 594 },
    { name: 'iPad landscape (1180×820 viewport)', w: 1140, h: 600 },
    { name: 'iPad study board', w: 1180, h: 732 },
    { name: 'iPad portrait', w: 780, h: 950 },
    { name: 'phone landscape', w: 800, h: 240 },
  ];
  for (const c of cases) {
    it(`keeps every box inside the canvas and apart (${c.name})`, () => {
      const lay = studioWallLayout(c.w, c.h);
      expect(lay.rows.map((r) => r.posters.length).reduce((s, n) => s + n, 0)).toBe(ROSTER.length);
      expect(lay.cells).toHaveLength(AQUARIUM.length);
      const W = Math.max(240, c.w), H = Math.max(240, c.h);
      const posters = lay.rows.flatMap((r) => r.posters);
      const fixed = [lay.showstopper, lay.aquarium, lay.tank, ...lay.rows.map((r) => r.label)];
      for (const b of [...fixed, ...posters, ...lay.cells]) inside(b, W, H);
      // chips, labels and posters never collide with each other or the tank
      const solid = [lay.showstopper, lay.aquarium, lay.tank, ...posters];
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
        if (i === 1 && j === 2 && !lay.portrait) continue; // the Aquarium chip heads the tank column (above it)
        expect(overlaps(solid[i]!, solid[j]!), `${c.name}: boxes ${i} and ${j}`).toBe(false);
      }
      for (const r of lay.rows) for (const p of posters) if (!lay.portrait) expect(overlaps(r.label, p)).toBe(false);
      for (const cell of lay.cells) {
        expect(cell.x).toBeGreaterThanOrEqual(lay.tank.x - 0.01);
        expect(cell.x + cell.w).toBeLessThanOrEqual(lay.tank.x + lay.tank.w + 0.01);
        expect(cell.y + cell.h).toBeLessThanOrEqual(lay.tank.y + lay.tank.h + 0.01);
      }
    });
  }

  it('uses the study arrangement: 8×2 tank on phones, a tall 2×8 tank on iPad', () => {
    const phone = studioWallLayout(382, 470), ipad = studioWallLayout(1140, 600);
    expect([phone.portrait, phone.tankCols, phone.compact]).toEqual([true, 8, true]);
    expect([ipad.portrait, ipad.tankCols, ipad.compact]).toEqual([false, 2, false]);
    expect(ipad.tank.h).toBeGreaterThan(ipad.tank.w);
    // posters on the phone stay tappable-size readable
    expect(phone.rows[0]!.posters[0]!.h).toBeGreaterThanOrEqual(26);
    expect(ipad.rows[0]!.posters[0]!.h).toBeGreaterThanOrEqual(60);
  });
});

describe('Spin-Fu arcade card', () => {
  it('shows Showstopper and Aquarium progress', () => {
    const save: SpinFuSave = { ...base, pairingsCleared: ROSTER.slice(0, 20).map((p) => p.id), actsS: ROSTER.slice(0, 9).map((p) => p.id), actsS2: ROSTER.slice(0, 5).map((p) => p.id), caughtSpecies: AQUARIUM.slice(0, 9) };
    expect(spinfu.progressLine?.(save)).toBe(`Best 4 waves · ${(100).toLocaleString()} pts · 5/36 acts · 9/16 catches`);
    expect(spinfu.progressLine?.(base)).toContain('0/36 acts · 0/16 catches');
    expect(spinfu.progressLine?.(undefined)).toBeNull();
  });

  it('carries the Studio Wall as its post-ride Summary panel', async () => {
    expect(spinfu.detail.label).toBe('Studio Wall');
    const panel = await spinfu.detail.load();
    expect(typeof panel.draw).toBe('function');
    expect(panel.animated).toBe(true);
  });
});

describe('Backstage lobby layout', () => {
  // The lobby is drawn by the in-game renderer: full-bleed backdrop, everything else above the shell HUD.
  const cases = [
    { name: 'phone portrait', W: 402, H: 714, insets: { top: 0, right: 0, bottom: 150, left: 0 } },
    { name: 'iPad landscape', W: 1180, H: 820, insets: { top: 0, right: 0, bottom: 110, left: 0 } },
    { name: 'iPad portrait', W: 820, H: 1180, insets: { top: 0, right: 0, bottom: 130, left: 0 } },
    { name: 'phone landscape', W: 844, H: 390, insets: { top: 0, right: 40, bottom: 96, left: 40 } },
  ];
  for (const c of cases) {
    it(`keeps title, wall and start bar inside the safe area and apart (${c.name})`, () => {
      const safe = computeLayout(c.W, c.H, c.insets).safe;
      const lay = backstageLayout(safe);
      for (const b of [lay.title, lay.wall, lay.prompt]) {
        expect(b.x).toBeGreaterThanOrEqual(safe.x);
        expect(b.y).toBeGreaterThanOrEqual(safe.y);
        expect(b.x + b.w).toBeLessThanOrEqual(safe.x + safe.w + 0.01);
        expect(b.y + b.h, `${c.name}: below the HUD`).toBeLessThanOrEqual(c.H - c.insets.bottom + 0.01);
        expect(b.w).toBeGreaterThan(0);
      }
      expect(lay.title.y + lay.title.h).toBeLessThanOrEqual(lay.wall.y);
      expect(lay.wall.y + lay.wall.h).toBeLessThanOrEqual(lay.prompt.y);
      expect(lay.wall.h).toBeGreaterThan(c.H * 0.3); // the wall is the point of the lobby
      expect(lay.prompt.h).toBeGreaterThanOrEqual(62);
    });
  }
});

describe('Studio Wall ride highlights', () => {
  it('reads new seals and first catches from the ride events', () => {
    const ev = (type: string, data: Record<string, unknown>) => ({ t: 0, type, data });
    const hi = rideHighlights({ events: [
      ev('wave-clear', { pairing: 'a', rank: 'S', newSeal: 1 }),
      ev('wave-clear', { pairing: 'b', rank: 'S', newSeal: 2 }),
      ev('wave-clear', { pairing: 'c', rank: 'S', newSeal: 0 }),
      ev('wave-clear', { pairing: 'd', rank: 'A', newSeal: 0 }),
      ev('winch-catch', { species: 'giant_boot', first: true }),
      ev('winch-catch', { species: 'king_crab', first: false }),
      { t: 0, type: 'winch-catch' },
    ] });
    expect([...hi.acts]).toEqual([['a', 1], ['b', 2]]);
    expect([...hi.catches]).toEqual(['giant_boot']);
    expect(rideHighlights(undefined).acts.size).toBe(0);
    expect(rideHighlights({ events: 'x' }).catches.size).toBe(0);
  });
});
