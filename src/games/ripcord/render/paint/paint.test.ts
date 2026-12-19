import { describe, expect, it } from 'vitest';
import { playH, stageSize, viewOf } from './stage';
import { DISTRICTS, LOOKS, districtOf } from './palette';
import { sceneOf } from './scenery';
import { MANIFEST } from './art';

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
    expect(districtOf('???')).toBe('bellyard');
  });

  it('gives every district a complete look and a plate set that shipped', () => {
    for (const d of DISTRICTS) {
      const L = LOOKS[d];
      expect(L.stone).toHaveLength(6);
      expect(L.trim).toHaveLength(4);
      expect(L.sky.length).toBeGreaterThanOrEqual(4);
      const sc = sceneOf(d);
      expect(MANIFEST.sets[sc.set].far).toBeTruthy();
      expect(MANIFEST.sets[sc.set].mid).toBeTruthy();
      expect(sc.par.far).toBeLessThan(sc.par.mid);
      expect(sc.par.mid).toBeLessThan(sc.par.near);
      expect(sc.par.near).toBeLessThan(1);
      expect(sc.par.fore).toBeGreaterThan(1);
    }
  });

  it('lets a themed stage borrow its own plates inside any district', () => {
    expect(sceneOf('Foundry', 'rooftops').set).toBe('rooftops');
    expect(sceneOf('Foundry', 'rooftops').district).toBe('foundry');
    expect(sceneOf('Red Quarter', 'ferry').set).toBe('ferry');
  });

  it('ships the tile atlas the painter reads', () => {
    expect(Object.keys(MANIFEST.tiles.rects)).toHaveLength(18);
    for (const [x, y, w, h] of Object.values(MANIFEST.tiles.rects)) {
      expect(w).toBe(MANIFEST.tiles.size);
      expect(h).toBe(MANIFEST.tiles.size);
      expect(x % w).toBe(0);
      expect(y % h).toBe(0);
    }
  });
});
