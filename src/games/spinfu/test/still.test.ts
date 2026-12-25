import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildConveyorRig, createMatFactory } from '../render/models';
import { ROSTER } from '../sim/roster';

// The shell draws Spin-Fu once per sim step (`GameRenderer.still`), so whatever a repeated picture changes must say so.
describe('conveyor rig drawn twice from the same step', () => {
  const pose = (root: THREE.Object3D) => {
    const out: number[] = [];
    root.traverse((o) => out.push(+o.visible, ...o.position.toArray(), o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, ...o.scale.toArray()));
    return out.join();
  };
  const linear = ROSTER.filter((p) => p.mode !== 'orbit' && p.mode !== 'tug');
  /** 6 s of a stage at 30 steps a second, each drawn twice; `quiet` steps are the ones that asked for no second picture. */
  const ride = (id: string) => {
    const { mode, weapon } = linear.find((p) => p.id === id)!, rig = buildConveyorRig(createMatFactory());
    rig.setWeapon(weapon.id, mode);
    const seen = { quiet: 0, asked: 0, moved: 0, quietMoved: 0 };
    for (let i = 0; i < 180; i++) {
      const t = i / 30, step = { mode, t, beltOffset: t, angle: t * 8, dropY: 0, jawOpen: 0.5 + 0.5 * Math.sin(t * 8), winchTension: 0.5, catchPos: { x: 1, y: 1 }, loadingPct: i / 2, factoryCharge: 0.5, launchFlight: (t * 0.5) % 1 };
      rig.update(step);
      const asked = rig.perPicture, first = pose(rig.root);
      rig.update(step);
      const moved = pose(rig.root) !== first;
      seen[asked ? 'asked' : 'quiet']++;
      if (moved) seen.moved++;
      if (moved && !asked) seen.quietMoved++;
    }
    rig.dispose();
    return seen;
  };

  it.each(linear.map((p) => p.id))('%s changes only where it says so', (id) => { expect(ride(id).quietMoved).toBe(0); });
  it('asks for every picture in the laundry and right after a gator bite, and only then', () => {
    const laundry = ride('laundry_spin');
    expect(laundry).toMatchObject({ quiet: 0, asked: 180 }); expect(laundry.moved).toBeGreaterThan(0);
    const gator = ride('gator_piranhas');
    expect(gator.moved).toBeGreaterThan(0); expect(gator.quiet).toBeGreaterThan(90);
    expect(ride('sawmill_logs')).toMatchObject({ asked: 0, moved: 0 });
  });
});
