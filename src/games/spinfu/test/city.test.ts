// The Piano Hoist city: nothing stands in a road or off the ground, and no shot of the climb sees where the ground ends.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fogRangeForDistance } from '../../kit/threeFx';
import { fitCamera, stageFraming, stageViewOffset } from '../render/camera';
import { CITY_AVENUES, CITY_FOG_FAR, CITY_GROUND, CITY_STREETS, cityBlocks } from '../render/city';
import { CLIMB_TOWER_FLOORS } from '../sim/roster';

interface Ground { halfW: number; nearZ: number; farZ: number }

/** Points around the screen's border that look at bare air past the ground's edge, nearer than the fog's end. */
function edgesSeen(ground: Ground, W: number, H: number, floors: number): number {
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const vo = stageViewOffset(W, H, insets);
  const cam = new THREE.PerspectiveCamera(vo.fovDeg, vo.fullW / vo.fullH, 0.5, 400);
  cam.setViewOffset(vo.fullW, vo.fullH, 0, vo.offY, vo.w, vo.h);
  cam.updateProjectionMatrix();
  const pose = fitCamera(stageFraming({ pairingId: 'piano_hoist', conveyor: { active: true, mode: 'climb', cuts: floors }, weapon: { reach: 3 }, enemies: [] }), vo.safeAspect);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.lookAt(pose.lookX, pose.lookY, pose.lookZ);
  cam.updateMatrixWorld();
  const fogEnd = fogRangeForDistance(CITY_FOG_FAR * 0.4, CITY_FOG_FAR, 18, pose.dist).far;
  const forward = cam.getWorldDirection(new THREE.Vector3());
  let seen = 0;
  for (let i = 0; i <= 40; i++) {
    for (let j = 0; j <= 40; j++) {
      const ray = new THREE.Vector3(i / 20 - 1, j / 20 - 1, 0.5).unproject(cam).sub(cam.position).normalize();
      if (ray.y >= 0) continue;
      const hit = ray.multiplyScalar(-cam.position.y / ray.y);
      if (hit.dot(forward) >= fogEnd) continue;
      hit.add(cam.position);
      if (Math.abs(hit.x) > ground.halfW || hit.z > ground.nearZ || hit.z < ground.farZ) seen++;
    }
  }
  return seen;
}

describe('Piano Hoist city', () => {
  const screens = [[1180, 820], [820, 1180], [1920, 900], [844, 390]] as const;

  it('runs past the fog at every floor and screen shape', () => {
    for (const [W, H] of screens) {
      for (let f = 0; f < CLIMB_TOWER_FLOORS; f++) expect(edgesSeen(CITY_GROUND, W, H, f), `${W}x${H} floor ${f}`).toBe(0);
      // Baseline: the plain floor the other side-view stages stand on ends in plain sight up here.
      expect(edgesSeen({ halfW: 38, nearZ: 26, farZ: -26 }, W, H, 10)).toBeGreaterThan(0);
    }
  });

  it('stands every building on the ground, clear of the roads and of each other', () => {
    const all = cityBlocks();
    expect(new Set(all.map((b) => b.row)).size).toBe(4); // shops, mid-rises, towers, skyline
    for (const b of all) {
      const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
      const name = `row ${b.row} x ${b.x}`;
      expect(Math.max(-x0, x1), name).toBeLessThan(CITY_GROUND.halfW);
      expect(z0, name).toBeGreaterThan(CITY_GROUND.farZ);
      for (const [s0, s1] of CITY_STREETS) expect(z1 <= s0 || z0 >= s1, name).toBe(true);
      for (const [a0, a1] of CITY_AVENUES) expect(x1 <= a0 || x0 >= a1, name).toBe(true);
      for (const o of all) {
        if (o === b) continue;
        const clear = Math.abs(o.x - b.x) >= (o.w + b.w) / 2 || Math.abs(o.z - b.z) >= (o.d + b.d) / 2;
        expect(clear, `${name} against row ${o.row} x ${o.x}`).toBe(true);
      }
    }
  });
});
