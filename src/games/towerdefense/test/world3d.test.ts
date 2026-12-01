import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { layout } from '../render/layout';
import { toScreen } from '../render/fieldView';
import { frameField, toScreen3 } from '../render3d/camera';
import { toWorld } from '../render3d/env';
import { Track, speciesOf } from '../render3d/track';
import { want3d, renderPref } from '../render/view3d';
import { BAKED_LEVELS } from '../sim/baked';
import { levelGeometry } from '../sim/level';
import { FIELD_H, FIELD_W } from '../sim/road';

const level = Object.values(BAKED_LEVELS)[0];
const SIZES: Array<[number, number, number]> = [[1366, 1024, 120], [1180, 820, 96], [820, 1180, 96], [844, 390, 80], [390, 844, 90]];
const at = (cam: THREE.Camera, W: number, H: number, p: { x: number; y: number }, h = 0) => { const q = toWorld(p); return toScreen3(cam, W, H, new THREE.Vector3(q.x, h, q.z)); };

describe('3D battlefield camera', () => {
  for (const [W, H, bottom] of SIZES) {
    it(`frames the field inside the HUD-clear box at ${W}x${H}`, () => {
      const L = layout(W, H, { top: 0, right: 0, bottom, left: 0 }, true, level), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
      frameField(cam, W, H, L.field);
      // the road's run in from the hive starts off the map (in the cave): only its on-field part counts
      const pts = [...level.pads, level.turret, ...levelGeometry(level).road.filter((q) => q.x >= 0 && q.x <= FIELD_W && q.y >= 0 && q.y <= FIELD_H)];
      for (const p of pts) for (const h of [0, 0.5]) {
        const q = at(cam, W, H, p, h);
        expect(q.x).toBeGreaterThanOrEqual(0); expect(q.x).toBeLessThanOrEqual(W);
        expect(q.y).toBeGreaterThanOrEqual(0); expect(q.y).toBeLessThanOrEqual(H - bottom); // nothing important under the HUD
      }
    });
    it(`keeps the 2D field's orientation at ${W}x${H} (taps and the D-pad's pad steps)`, () => {
      const L = layout(W, H, { top: 0, right: 0, bottom, left: 0 }, true, level), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
      frameField(cam, W, H, L.field);
      const a = { x: 30, y: 40 }, b = { x: 50, y: 70 }, A = at(cam, W, H, a), B = at(cam, W, H, b), A2 = toScreen(L.field, a), B2 = toScreen(L.field, b);
      // the same screen direction (sign of each axis) as the 2D field
      expect(Math.sign(B.x - A.x)).toBe(Math.sign(B2.x - A2.x));
      expect(Math.sign(B.y - A.y)).toBe(Math.sign(B2.y - A2.y));
    });
  }
});

describe('3D aliens', () => {
  it('maps every alien kind to a species, the boss by its brood', () => {
    expect(speciesOf('mini', 'blue')).toBe('skitter');
    expect(speciesOf('dart', 'blue')).toBe('glider');
    expect(speciesOf('brute', 'red')).toBe('warrior');
    expect(speciesOf('carrier', 'purple')).toBe('brood');
    expect(speciesOf('boss', 'red')).toBe('molten');
    expect(speciesOf('boss', 'blue')).toBe('storm');
    expect(speciesOf('boss', 'purple')).toBe('tyrant');
  });
  it('walks a track by the level distance, carrying on straight past its ends', () => {
    const tr = new Track(10, (d) => ({ x: d * 0.2, z: 0 }), 0.2);
    expect(tr.at(1).x).toBeCloseTo(1); expect(tr.at(1).tx).toBeCloseTo(1);
    expect(tr.at(3).x).toBeCloseTo(3); // past the end (2 world units)
    expect(tr.at(-1).x).toBeCloseTo(-1);
  });
});

describe('render choice', () => {
  it('defaults to 3D and stays 2D outside a browser', () => {
    expect(renderPref()).toBe('3d');
    expect(want3d()).toBe(false);
  });
});
