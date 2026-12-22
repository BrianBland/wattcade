import { describe, expect, it } from 'vitest';
import { playH, stageSize, viewOf } from './stage';
import { DISTRICTS, LOOKS, districtOf } from './palette';
import { sceneOf } from './scenery';
import { MANIFEST } from './art';
import { HI } from './hires';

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
    expect(districtOf('Kennel Line')).toBe('kennel');
    expect(districtOf('Red Quarter')).toBe('market');
    expect(districtOf('Foundry')).toBe('foundry');
    expect(districtOf('Ossuary')).toBe('ossuary');
    expect(districtOf('Cathedral')).toBe('cathedral');
    expect(districtOf('Bell yard')).toBe('bellyard');
    expect(districtOf(undefined, 'escape')).toBe('daybreak');
    // v4 names and Run's chunk grammars
    expect(districtOf('Antenna Roofs')).toBe('bellyard');
    expect(districtOf('Maglev Kennels')).toBe('kennel');
    expect(districtOf('Night Market')).toBe('market');
    expect(districtOf('Bone Foundry')).toBe('foundry');
    expect(districtOf('Scrapyard')).toBe('ossuary');
    expect(districtOf('The Heart')).toBe('cathedral');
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
      expect(HI.plates[`mid-${sc.set}-${d}`], d).toBeTruthy();
      expect(sc.par.far).toBeLessThan(sc.par.mid);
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
  const hsv = (c: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b),
      d = mx - mn;
    let h = 0;
    if (d > 0) h = mx === r ? (((g - b) / d) % 6) * 60 : mx === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    return [(h + 360) % 360, mx ? d / mx : 0, mx] as const;
  };
  const heroRed = (c: string) => {
    const [h, s, v] = hsv(c);
    return (h >= 345 || h <= 9) && s >= 0.6 && v >= 0.74;
  };
  const warmRed = (c: string) => {
    const [h, s, v] = hsv(c);
    return (h >= 342 || h <= 22) && s >= 0.45 && v >= 0.3;
  };

  it('the rule sees the hero\'s reds as his and a lantern\'s ember as the backdrop\'s', () => {
    for (const c of ['#c81c32', '#f2404e', '#ff2a1a', '#ff0000']) expect(heroRed(c), c).toBe(true);
    for (const c of ['#e0481a', '#a8200e', '#ff8a1c', '#ff3ad0']) expect(heroRed(c), c).toBe(false);
  });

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
    expect(Object.keys(MANIFEST.tiles.rects)).toHaveLength(12);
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
  const hsv = (c: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
    const mx = Math.max(r, g, b),
      d = mx - Math.min(r, g, b);
    const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: mx ? d / mx : 0, v: mx };
  };
  it('lights every district in at least three hue families, its lead first, and never in the hero\'s red', () => {
    for (const d of DISTRICTS) {
      const L = LOOKS[d];
      const hues = L.signs.map(hsv).filter((c) => c.s > 0.3 && c.v > 0.5);
      // families: hues at least 40 degrees apart
      const fam: number[] = [];
      for (const { h } of hues) if (fam.every((f) => Math.min(Math.abs(f - h), 360 - Math.abs(f - h)) >= 40)) fam.push(h);
      expect(fam.length, `${d} ${fam.map(Math.round)}`).toBeGreaterThanOrEqual(3);
      expect(hsv(L.signs[0]).s, d).toBeGreaterThan(0.45);
      for (const c of [...L.signs, ...L.rooms, ...(L.under ? [L.under] : [])]) {
        const { h, s, v } = hsv(c);
        expect((h >= 345 || h <= 9) && s >= 0.6 && v >= 0.74, `${d} ${c}`).toBe(false);
      }
    }
  });
  it('builds in near-neutral stone and steel, so the lights are the colour', () => {
    for (const d of DISTRICTS)
      for (const c of [...LOOKS[d].stone.slice(2), ...LOOKS[d].trim]) {
        const { s, v } = hsv(c);
        // chroma, not HSV saturation: a near-black's saturation means nothing
        expect(s * v, `${d} ${c}`).toBeLessThan(0.2);
      }
    // (and the lead lights are not: the check can fail)
    for (const d of DISTRICTS) expect(hsv(LOOKS[d].signs[0]).s * hsv(LOOKS[d].signs[0]).v, d).toBeGreaterThan(0.4);
  });
});

describe('colour identity', () => {
  // OKLab, to measure how far apart two districts' key colours look
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const ok = ([r, g, b]: number[]) => {
    const R = lin(r),
      G = lin(g),
      B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363020883 * G + 0.0514459929 * B),
      m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B),
      s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  it('gives every district its own key: sky, far city and lamp light far apart in OKLab', async () => {
    const { gradeOf, gradeRGB } = await import('./values');
    const hx = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    // the look's own key colours plus a neutral plate grey through its far grade (v4 plates are painted in key)
    const key = (d: (typeof DISTRICTS)[number]) => {
      const L = LOOKS[d];
      return [hx(L.sky[3]), hx(L.far[1]), hx(L.glow), gradeRGB(140, 140, 140, gradeOf(d, 'far'))].flatMap((c) => ok(c));
    };
    const keys = DISTRICTS.map((d) => [d, key(d)] as const);
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++) {
        const [a, ka] = keys[i],
          [b, kb] = keys[j];
        expect(Math.hypot(...ka.map((v, k) => v - kb[k])), `${a} vs ${b}`).toBeGreaterThan(0.12);
      }
  });

  it('keeps off-hue accents (gold bells, lamp glass) closer to their own colour than the lilac wash', async () => {
    const { gradeOf, gradeRGB } = await import('./values');
    const g = gradeOf('ossuary', 'mid');
    const gold = gradeRGB(230, 170, 60, g);
    // the gold stays warm (red over blue) in the teal underground
    expect(gold[0]).toBeGreaterThan(gold[2]);
  });
});

describe('value grade', () => {
  it('pushes the far plate brighter than the mid plate and keeps lit accents', async () => {
    const { gradeOf, gradeRGB } = await import('./values');
    for (const d of DISTRICTS) {
      const far = gradeOf(d, 'far'),
        mid = gradeOf(d, 'mid');
      const L = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // the same painted grey lands darker in the mid layer than in the far one
      const grey = [150, 140, 160];
      expect(L(gradeRGB(grey[0], grey[1], grey[2], mid))).toBeLessThan(L(gradeRGB(grey[0], grey[1], grey[2], far)));
      // mid-plate tones stay under the actors' value range
      expect(L(gradeRGB(200, 190, 210, mid))).toBeLessThan(255 * 0.45);
      // a lamp-orange window in the mid plate keeps more of its value than a grey of the same luma
      const lamp = gradeRGB(255, 170, 60, mid),
        dull = gradeRGB(180, 180, 180, mid);
      expect(L(lamp)).toBeGreaterThan(L(dull));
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
