import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { testProfile } from '../../../core';
import { synthTimeline } from '../../../media/synth/queue';
import { buildTrack } from '../sim/track';
import { Path, LW, newFrame } from '../render/path';
import { layout } from '../render/layout';
import { cameraMotionFx, createChaseCameraScratch, solveChaseCamera } from '../render/camera';
import { Gauge } from '../render/gauge';

function projectCraftScreenY(
  path: Path,
  dCraft: number,
  shipX: number,
  roll: number,
  W: number,
  H: number,
  insetB: number,
  fov = 70,
): number {
  const L = layout(W, H, insetB);
  const cam = new THREE.PerspectiveCamera(fov, W / H, 0.3, 2000);
  cam.setViewOffset(W, H, 0, L.viewOffsetY, W, H);
  cam.updateProjectionMatrix();

  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const up = new THREE.Vector3();
  solveChaseCamera(path, dCraft, shipX, roll, pos, look, up, createChaseCameraScratch());

  cam.position.copy(pos);
  cam.up.copy(up);
  cam.lookAt(look);
  cam.updateMatrixWorld(true);

  const fr = newFrame();
  path.at(dCraft, fr);
  // Check the rear/bottom of the hull (~1.4 m behind centre along -forward, 0.7 m above track)
  const tail = fr.p.clone().addScaledVector(fr.r, shipX * LW).addScaledVector(fr.u, 0.7).addScaledVector(fr.f, -1.4);
  tail.project(cam);
  return (1 - tail.y) * 0.5 * H;
}

describe('Cadenza chase camera framing', () => {
  const tl = synthTimeline({ style: 'edm', songs: 2, seed: 1, mix: 'automix' });
  const track3 = buildTrack(tl, { difficulty: 'pro', mode: 'mono', seed: 1, lanes: 3 });
  const path3 = new Path(track3);
  const track5 = buildTrack(tl, { difficulty: 'pro', mode: 'mono', seed: 1, lanes: 5 });
  const path5 = new Path(track5);

  it('frames the craft cleanly above the bottom HUD inset on straight roads, steep climbs, helices, and launches', () => {
    const helix = track3.stunts.find((s) => s.kind === 'helix');
    const launch = track3.stunts.find((s) => s.kind === 'launch');
    expect(helix).toBeDefined();
    expect(launch).toBeDefined();

    const samples: Array<{ name: string; path: Path; p: number; x: number; roll: number }> = [
      { name: 'straight start', path: path3, p: 5, x: 0, roll: 0 },
      { name: 'helix climb centre', path: path3, p: (helix!.t0 + helix!.t1) / 2, x: 0, roll: 0 },
      { name: 'helix climb outer lane', path: path3, p: (helix!.t0 + helix!.t1) / 2, x: 1, roll: 0 },
      { name: 'manta 5-lane helix', path: path5, p: (helix!.t0 + helix!.t1) / 2, x: 2, roll: 0 },
      { name: 'launch roll mid', path: path3, p: (launch!.t0 + launch!.t1) / 2, x: 0, roll: 1 },
    ];

    for (const [W, H, insetB] of [[1180, 820, 150], [820, 1180, 170]] as const) {
      const usableBottom = H - insetB;
      for (const s of samples) {
        const y = projectCraftScreenY(s.path, s.path.distAt(s.p), s.x, s.roll, W, H, insetB);
        // Positive baseline: craft is on-screen in the lower play band, never floating near the top.
        expect(y, `${s.name} ${W}×${H} above top`).toBeGreaterThan(usableBottom * 0.35);
        // Critical invariant: craft tail stays comfortably above the bottom HUD bar.
        expect(y, `${s.name} ${W}×${H} clears HUD`).toBeLessThan(usableBottom - 16);
      }
    }
  });

  it('keeps the menu camera (dCraft = 0) looking down the road instead of pitching down at the floor', () => {
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3();
    solveChaseCamera(path3, 0, 0, 0, pos, look, up, createChaseCameraScratch());
    const dir = look.clone().sub(pos).normalize();
    // Looking down the road: mostly horizontal (y > -0.3), not pitched straight at the floor.
    expect(dir.y).toBeGreaterThan(-0.3);
  });

  it('preserves smoothed gauge fill across 30s track window rebuilds', () => {
    const g1 = new Gauge(path3);
    g1.update(100, { fill: 16, target: 16, ceil: null, state: 'ok' }, 1, 0.5, 1);
    expect(g1.currentFill).toBeGreaterThan(10);
    const g2 = new Gauge(path3, g1.currentFill);
    expect(g2.currentFill).toBeCloseTo(g1.currentFill, 5);
  });

  it('suppresses camera shake, FOV punches, screen flashes, and aberration under reducedMotion', () => {
    const normalProfile = testProfile();
    const reducedProfile = testProfile({ settings: { ...normalProfile.settings, reducedMotion: true } });
    const inputs = { reducedFlash: false, motion: 1, traumaIntensity: 0.8, roll: 0.5, launchKick: 1, drop: true, overdrive: true, bass: 0.9 };
    // Positive baseline: normal profile produces active shake, flash, aberration, and dynamic FOV.
    const normal = cameraMotionFx({ ...inputs, profile: normalProfile });
    expect(normal.reduced).toBe(false);
    expect(normal.shakeAmp).toBeGreaterThan(0.5);
    expect(normal.flashScale).toBeGreaterThan(0.5);
    expect(normal.aberrScale).toBeGreaterThan(0.5);
    expect(normal.fov).not.toBe(70);
    // Suppressed under profile reducedMotion.
    const suppressed = cameraMotionFx({ ...inputs, profile: reducedProfile });
    expect(suppressed.reduced).toBe(true);
    expect(suppressed.shakeAmp).toBe(0);
    expect(suppressed.flashScale).toBe(0);
    expect(suppressed.aberrScale).toBe(0);
    expect(suppressed.fov).toBe(70);
  });
});
