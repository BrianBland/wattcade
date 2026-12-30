import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitCamera, HEADER_SAFE_PX, hudViewOffset, stageFraming, stageViewOffset, type FramingInput } from '../render/camera';
import { computeLayout } from '../render/layout';
import { LAUNCH_RIDER_X, LAUNCH_SLING_X, LAUNCH_TARGET_X } from '../sim/roster';

function input(mode: string, extra: Partial<FramingInput['conveyor']> = {}): FramingInput {
  return {
    pairingId: 'test',
    conveyor: { active: mode !== 'orbit', mode, ...extra },
    weapon: { reach: 3 },
    enemies: [],
  };
}

/** Project the 8 corners of a framing box and return their screen-space rows/cols. */
function projectBox(W: number, H: number, top: number, bottom: number, f: ReturnType<typeof stageFraming>) {
  const vo = hudViewOffset(W, H, top, bottom);
  const cam = new THREE.PerspectiveCamera(vo.fovDeg, vo.fullW / vo.fullH, 0.5, 400);
  cam.setViewOffset(vo.fullW, vo.fullH, 0, vo.offY, vo.w, vo.h);
  cam.updateProjectionMatrix();
  const pose = fitCamera(f, vo.safeAspect);
  cam.position.set(pose.x, pose.y, pose.z);
  cam.lookAt(pose.lookX, pose.lookY, pose.lookZ);
  cam.updateMatrixWorld();
  const pts: Array<{ x: number; y: number }> = [];
  const v = new THREE.Vector3();
  // A camera-facing box: halfW across the screen, halfH along the camera's up vector.
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      v.set(f.cx, f.cy, f.cz).addScaledVector(right, sx * f.halfW).addScaledVector(up, sy * f.halfH).project(cam);
      pts.push({ x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H });
    }
  }
  return pts;
}

describe('Spin-Fu fit-to-content camera', () => {
  const viewports = [
    { name: 'iPad landscape', W: 1180, H: 820, top: 56, bottom: 92, modes: ['orbit', 'conveyor', 'factory', 'balance', 'launcher', 'climb', 'loading', 'tug'] },
    // the stages whose width only a narrow screen puts to the test
    { name: 'iPad portrait', W: 820, H: 1180, top: 56, bottom: 92, modes: ['orbit', 'conveyor', 'balance', 'climb'] },
    { name: 'big HUD', W: 1024, H: 768, top: 80, bottom: 200, modes: ['orbit', 'conveyor'] },
  ];

  for (const vp of viewports) {
    for (const mode of vp.modes) {
      it(`keeps the ${mode} stage box inside the HUD-safe area (${vp.name})`, () => {
        const pts = projectBox(vp.W, vp.H, vp.top, vp.bottom, stageFraming(input(mode)));
        for (const p of pts) {
          expect(p.x).toBeGreaterThanOrEqual(-1);
          expect(p.x).toBeLessThanOrEqual(vp.W + 1);
          expect(p.y).toBeGreaterThanOrEqual(vp.top - 1);
          expect(p.y).toBeLessThanOrEqual(vp.H - vp.bottom + 1);
        }
        // Positive baseline: the box actually fills a good share of the safe area (not a speck).
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        const fillW = (Math.max(...xs) - Math.min(...xs)) / vp.W;
        const fillH = (Math.max(...ys) - Math.min(...ys)) / (vp.H - vp.top - vp.bottom);
        expect(Math.max(fillW, fillH)).toBeGreaterThan(0.85);
      });
    }
  }

  it('zooms out as the balance stack grows', () => {
    const lo = fitCamera(stageFraming(input('balance', { balanceStack: 1 })), 1.5).dist;
    const hi = fitCamera(stageFraming(input('balance', { balanceStack: 12 })), 1.5).dist;
    expect(hi).toBeGreaterThan(lo * 1.3);
  });

  it('sets the slingshot target well down the lane, with the bike and the whole bullseye in shot', () => {
    expect(LAUNCH_TARGET_X - LAUNCH_SLING_X).toBeGreaterThan(12);
    const f = stageFraming(input('launcher'));
    expect(f.cx - f.halfW).toBeLessThan(LAUNCH_RIDER_X - 1);
    expect(f.cx + f.halfW).toBeGreaterThan(LAUNCH_TARGET_X + 2.1); // the bullseye's radius
  });

  it('widens the orbit shot for enemies that have walked in, but ignores the spawn ring', () => {
    const base = input('orbit');
    const near = fitCamera(stageFraming(base), 1.5).dist;
    const spawned = fitCamera(stageFraming({ ...base, enemies: [{ x: 11.2, z: 0, r: 0.6, state: 'approach' }] }), 1.5).dist;
    const inside = fitCamera(stageFraming({ ...base, enemies: [{ x: 9.6, z: 0, r: 0.6, state: 'approach' }] }), 1.5).dist;
    expect(spawned).toBeCloseTo(near, 5);
    expect(inside).toBeGreaterThan(near * 1.15);
  });
});

describe('stage view band (minimal shell chrome)', () => {
  it('stops above the wave timer whether or not the shell reserves a bottom inset', () => {
    for (const [W, H] of [[1180, 820], [820, 1180], [390, 844]] as const) {
      for (const bottom of [0, 92]) {
        const insets = { top: 0, right: 0, bottom, left: 0 };
        const vo = stageViewOffset(W, H, insets);
        const lay = computeLayout(W, H, insets);
        // offY = rows reserved under the band; the band ends at H - offY, above the timer bar.
        expect(H - vo.offY).toBeLessThanOrEqual(lay.waveBar.y);
        expect(H - vo.offY).toBeGreaterThan(lay.waveBar.y - 20);
        expect(vo.offY).toBeGreaterThanOrEqual(bottom);
      }
      // Positive baseline: with no shell bar, the old band (shell inset only) ran under the timer.
      const old = hudViewOffset(W, H, HEADER_SAFE_PX, 0);
      expect(H - old.offY).toBeGreaterThan(computeLayout(W, H, { top: 0, right: 0, bottom: 0, left: 0 }).waveBar.y);
    }
  });
});
