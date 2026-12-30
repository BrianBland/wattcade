import { describe, expect, it } from 'vitest';
import { playH, stageSize, viewOf } from './stage';
import { makeRng } from '../../../../core/rng';
import { buildCourse } from '../../sim/course';
import { DISTRICTS, LOOKS, districtOf } from './palette';
import { sceneOf } from './scenery';
import { MANIFEST } from './art';
import { HI } from './hires';
import { hsv, rgb } from './kit';

const hsvOf = (c: string) => hsv(rgb(c));
const heroRed = (c: string) => {
  const [h, s, v] = hsvOf(c);
  return (h >= 345 || h <= 9) && s >= 0.6 && v >= 0.74;
};

describe('pixel stage', () => {
  it('sizes the buffer in art pixels and clamps px', () => {
    expect(stageSize(1180, 820, 3)).toEqual({ w: 394, h: 274, px: 3, insetBottom: 0 });
    expect(stageSize(1180, 820, 9).px).toBe(6);
    expect(stageSize(1180, 820, 0).px).toBe(3);
  });

  it('keeps the play area above the HUD inset', () => {
    const s = stageSize(1180, 820, 3, 92);
    expect(playH(s)).toBe(274 - 31);
    const v = viewOf(s, { x: 0, y: 0, zoom: 90 });
    // the camera point sits at the centre of the play area, never under the HUD
    expect(v.toScreen(0, 0)[1]).toBeLessThan(s.h - s.insetBottom / s.px);
  });

  it('snaps the world origin to whole art pixels (no sub-pixel crawl)', () => {
    const s = stageSize(1180, 820, 3);
    for (const x of [0, 0.013, 1.37, 12.0049, 1e4 + 0.333]) {
      const v = viewOf(s, { x, y: x * 0.37, zoom: 90 });
      expect(Number.isInteger(v.ox)).toBe(true);
      expect(Number.isInteger(v.oy)).toBe(true);
      expect(v.u).toBe(30);
      // the camera stays within half an art pixel of the centre
      const [cx] = v.toScreen(x, 0);
      expect(Math.abs(cx - s.w / 2)).toBeLessThanOrEqual(0.5);
    }
  });

  it('reports the visible world span', () => {
    const s = stageSize(1180, 820, 3);
    const v = viewOf(s, { x: 50, y: 0, zoom: 90 });
    expect(v.x0).toBeLessThan(50);
    expect(v.x1).toBeGreaterThan(50);
    expect(v.x1 - v.x0).toBeCloseTo(s.w / 30, 5);
  });
});

describe('districts', () => {
  it('maps district names, themes and chunk strings to a look', () => {
    // every district the course names finds its own look
    const names = [...new Set(buildCourse({ minutes: 45, rng: makeRng(3) }).stages.map((s) => s.districtName))];
    expect(names.length).toBeGreaterThan(3);
    expect(new Set(names.map((n) => districtOf(n))).size, names.join()).toBe(names.length);
    expect(districtOf(undefined, 'escape')).toBe('daybreak');
    expect(districtOf('ferry', 'ferry')).toBe('ossuary');
    expect(districtOf('roofs', 'rooftops')).toBe('bellyard');
    expect(districtOf('viaduct', 'escape')).toBe('daybreak');
    expect(districtOf('train', 'kennel')).toBe('kennel');
    expect(districtOf('???')).toBe('bellyard');
  });

  it('gives every district a complete look and a plate set that shipped', () => {
    for (const d of DISTRICTS) {
      const L = LOOKS[d];
      expect(L.stone).toHaveLength(6);
      expect(L.trim).toHaveLength(4);
      expect(L.sky.length).toBeGreaterThanOrEqual(4);
      const sc = sceneOf(d);
      expect(HI.plates[`far-${sc.set}-${d}`], d).toBeTruthy();
      expect(sc.par.far).toBeLessThan(sc.par.line);
      expect(sc.par.line).toBeLessThan(sc.par.mid);
      expect(sc.par.mid).toBeLessThan(sc.par.near);
      expect(sc.par.near).toBeLessThan(1);
      expect(sc.par.fore).toBeGreaterThan(1);
    }
  });

  it('keeps one look per district whatever the stage theme (v4: a district is one identity)', () => {
    expect(sceneOf('Foundry', 'rooftops').key).toBe(sceneOf('Foundry').key);
    expect(sceneOf('Red Quarter', 'ferry').key).toBe(sceneOf('Red Quarter').key);
    expect(sceneOf('Bell yard', 'procession').district).toBe('bellyard');
    // a grammar alone (the world harness) still finds its district
    expect(sceneOf('foundry').district).toBe('foundry');
  });

  // v6 red policy (the rider: "pops of color like red would also really help"): backdrops may carry warm reds
  // (lanterns, molten metal, signs, embers), a step warmer or darker than the hero's. Bright saturated pure red, the
  // hero's lining and eyes (#c81c32 #f2404e #ff2a1a), stays his, blood's and danger's: hue 345..9,
  // saturation >= 0.6, value >= 0.74 (hires.py HERO_RED measures the plates with the same rule).
  const warmRed = (c: string) => {
    const [h, s, v] = hsvOf(c);
    return (h >= 342 || h <= 22) && s >= 0.45 && v >= 0.3;
  };

  it('keeps the hero\'s pure red out of every district look, and gives the Night Market its red lanterns back', () => {
    for (const d of DISTRICTS) {
      const L = LOOKS[d];
      for (const c of [...L.glass, ...L.lit, ...L.cloth, L.glow, ...(L.hot ?? []), ...(L.lantern ?? []), ...L.sky]) expect(heroRed(c), `${d} ${c}`).toBe(false);
    }
    // positive baseline: the Market's lanterns are red (warm), not magenta
    expect(LOOKS.market.lantern?.some(warmRed)).toBe(true);
  });

  it('keeps the hero\'s pure red out of every hi-res plate, with warm reds back in the Market and the Foundry', () => {
    for (const [key, p] of Object.entries(HI.plates)) {
      // a lamp's anti-aliased rim may land in the band; nothing that reads as the hero's red
      expect(p.hero, key).toBeLessThan(0.002);
    }
    // positive baselines (the same files measured with the broad red rule): the Night Market's red neon and lanterns
    // and the Foundry's molten glow are back (v5b remapped them to magenta and umber), and the Heart keeps its crimson
    for (const k of ['mid-market-market', 'far-foundry-foundry', 'mid-foundry-foundry', 'mid-heart-cathedral']) expect(HI.plates[k].red, k).toBeGreaterThan(0.02);
  });

  it('ships the tile atlas the painter reads', () => {
    expect(Object.keys(MANIFEST.tiles.rects).length).toBeGreaterThan(0);
    for (const [x, y, w, h] of Object.values(MANIFEST.tiles.rects)) {
      expect(w).toBe(MANIFEST.tiles.size);
      expect(h).toBe(MANIFEST.tiles.size);
      expect(x % w).toBe(0);
      expect(y % h).toBe(0);
    }
  });
});

describe('towers', () => {
  it('never lets a room painted as open road stand in for the tower at the same place', async () => {
    const { roomId } = await import('./index');
    const road = { seed: 7, x0: 84 };
    expect(roomId({ ...road })).toBe(roomId(road));
    expect(roomId({ ...road, tower: {} as never })).not.toBe(roomId(road));
  });
});

describe('mid plate walk', () => {
  it('ping-pongs across the plate with seamless turns and wraps through 0', async () => {
    const { pingPong } = await import('./hires');
    for (const seed of [1, 2, 3, 99, 12345]) {
      const p = pingPong(391, seed);
      expect(p[0]).toBe(0);
      expect(p[1]).toBe(391);
      expect(p[p.length - 1]).toBe(0);
      for (const x of p) expect(x >= 0 && x <= 391).toBe(true);
      let total = 0;
      for (let i = 1; i < p.length; i++) total += Math.abs(p[i] - p[i - 1]);
      // a period well past the old 2w mirror
      expect(total).toBeGreaterThan(391 * 2.5);
    }
  });
});

describe('colour pops (the concept art: neutral steel, small bright lights in several colours)', () => {
  it('never lights a district in the hero\'s red', () => {
    for (const d of DISTRICTS) {
      const L = LOOKS[d];
      for (const c of [...L.signs, ...L.rooms, ...(L.under ? [L.under] : [])]) expect(heroRed(c), `${d} ${c}`).toBe(false);
    }
  });
});

describe('standing masses', () => {
  it('treats a block whose bottom rests on another solid as a standing wall, not a fall into the abyss', async () => {
    const { standsOn } = await import('./solids');
    type S = import('../run/types').Solid;
    const floor: S = { id: 1, kind: 'floor', x0: 0, x1: 30, top: -3.6, bottom: -43.6, variant: 0 };
    // the cathedral route: a ledge built down to the room floor (seed 7, 163.9 s read as half a black stage)
    const route: S = { id: 2, kind: 'ledge', x0: 13.8, x1: 22.1, top: 3.6, bottom: -3.6, variant: 0 };
    const hanging: S = { id: 3, kind: 'ledge', x0: 4, x1: 8, top: 1, bottom: 0.55, variant: 0 };
    expect(standsOn(route, [floor, route, hanging])).toBe(true);
    expect(standsOn(hanging, [floor, route, hanging])).toBe(false);
    expect(standsOn(floor, [floor, route, hanging])).toBe(false);
    // touching only at a corner is not resting on it
    expect(standsOn({ ...route, x0: 29.9, x1: 36 }, [floor])).toBe(false);
  });
});
