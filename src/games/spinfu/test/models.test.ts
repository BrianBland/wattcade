import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildRiderRig, buildWeaponRig, createMatFactory, disposeObject, SALMON_ICICLES, salmonIcicleTipWorldY, updateWeaponRig,
} from '../render/models';
import {
  PLATTER_ABOVE_ROOT, PLATTER_JIGGLE_MAX, PLATTER_LEAN, PLATTER_X, RIDER_HAT_TOP, RIDER_WHEEL_BOTTOM, TIGHTROPE_WIRE_R,
  tightropeRiderY, tightropeSagY,
} from '../render/tightrope';

function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function meshes(root: THREE.Object3D, onlyShown = true): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && (!onlyShown || shown(o))) out.push(o as THREE.Mesh); });
  return out;
}

describe('cyclist rig (merged, Art Lab cyclist r2c)', () => {
  const mats = createMatFactory();
  const rig = buildRiderRig('#ff4a7e', mats);

  it('draws in about 30 calls (was ~127 meshes) with ink only on the inked merged meshes', () => {
    const shownMeshes = meshes(rig.root);
    expect(shownMeshes.length).toBeGreaterThan(10);
    expect(shownMeshes.length).toBeLessThanOrEqual(30);
    const hulls = shownMeshes.filter((m) => m.name === '__outline');
    expect(hulls.length).toBeGreaterThan(0);
    for (const h of hulls) expect((h.parent as THREE.Mesh).isMesh).toBe(true);
  });

  it('keeps every part the renderer animates or toggles as its own object', () => {
    const animated = [rig.wheelHub, rig.crankSet, rig.frontWheel, rig.rearWheel, rig.leftLeg, rig.rightLeg, rig.scarfA, rig.scarfB, rig.body, rig.stars];
    expect(new Set(animated).size).toBe(animated.length);
    for (const part of animated) expect(meshes(part, false).length).toBeGreaterThan(0);
    // The front wheel and hub are hidden on linear stages, so they must not share meshes with the body.
    for (const m of meshes(rig.frontWheel, false)) expect(meshes(rig.rearWheel, false)).not.toContain(m);
    expect(rig.scarfA.isMesh && rig.scarfB.isMesh).toBe(true);
    expect(rig.leftLeg.parent).toBe(rig.body);
    expect(rig.crankSet.parent).toBe(rig.body);
  });

  it('builds the face splatters, waiter props and dizzy stars hidden and separately toggleable', () => {
    const toggled = [...Object.values(rig.faceSplatter), rig.waiterProps, rig.stars];
    for (const g of toggled) {
      expect(g.visible).toBe(false);
      expect(meshes(g, false).length).toBeGreaterThan(0);
    }
    const before = meshes(rig.root).length;
    rig.waiterProps.visible = true;
    expect(meshes(rig.root).length).toBeGreaterThan(before);
    rig.waiterProps.visible = false;
  });

  it('disposes without touching the shared factory materials', () => {
    disposeObject(rig.root, false);
    mats.disposeAll();
  });
});

describe('Frozen Salmon weapon (Art Lab salmon-weapon r2o4 / r3o1)', () => {
  it('hangs its icicles down under the belly with every tip clear of the deck at cruise', () => {
    expect(SALMON_ICICLES.length).toBeGreaterThanOrEqual(5);
    const lengths = new Set(SALMON_ICICLES.map(([, len]) => len));
    expect(lengths.size).toBeGreaterThanOrEqual(4);
    SALMON_ICICLES.forEach((_, i) => expect(salmonIcicleTipWorldY(i)).toBeGreaterThanOrEqual(0.02));
    // Positive baseline: the same icicles without the lift would dip into the deck.
    expect(Math.min(...SALMON_ICICLES.map((_, i) => salmonIcicleTipWorldY(i, 1.45, 0.72 - 0.12 * 1.45)))).toBeLessThan(0);
  });

  it('builds icicles pointing down, a back-on-top skin and twinkles that animate', () => {
    const mats = createMatFactory();
    const rig = buildWeaponRig('salmon', 1, '#b8f2ff', mats);
    const head = rig.arms[0]!.head;
    const icicles = head.getObjectByName('icicles') as THREE.Mesh;
    expect(icicles).toBeTruthy();
    icicles.geometry.computeBoundingBox();
    const body = head.getObjectByName('salmon body') as THREE.Mesh;
    body.geometry.computeBoundingBox();
    // Icicles sit at the bottom of the fish (fish-group space), not on its back.
    expect(icicles.geometry.boundingBox!.max.y).toBeLessThan(0);
    expect(icicles.geometry.boundingBox!.min.y).toBeLessThan(body.geometry.boundingBox!.min.y);
    // UVs: the top of the body samples the top of the canvas (v = 1, the dark back), the belly v = 0.
    const pos = body.geometry.attributes.position as THREE.BufferAttribute;
    const uv = body.geometry.attributes.uv as THREE.BufferAttribute;
    let top = 0, bottom = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) > pos.getY(top)) top = i;
      if (pos.getY(i) < pos.getY(bottom)) bottom = i;
    }
    expect(uv.getY(top)).toBeCloseTo(1, 3);
    expect(uv.getY(bottom)).toBeCloseTo(0, 3);

    const twinkles = head.userData.twinkles as THREE.Mesh[];
    expect(twinkles.length).toBe(2);
    updateWeaponRig(rig, 3.6, 85, false, 0.5, '#b8f2ff', 0, 'heavy');
    const a = twinkles[0]!.scale.x;
    updateWeaponRig(rig, 3.6, 85, false, 1.0, '#b8f2ff', 0, 'heavy');
    expect(twinkles[0]!.scale.x).not.toBeCloseTo(a, 3);
    // Shipped motion still drives the head: lag at speed, sag when slow.
    expect(head.rotation.y).toBeGreaterThan(0);
    updateWeaponRig(rig, 3.45, 0, false, 1.0, '#b8f2ff', 0, 'heavy');
    expect(head.rotation.z).toBeLessThan(0);
    disposeObject(rig.root, false);
    (rig.arms[0]!.trail.material as THREE.Material).dispose();
    mats.disposeAll();
  });
});

describe('tightrope pose (render/tightrope.ts)', () => {
  const mats = createMatFactory();
  const rig = buildRiderRig('#ff4a7e', mats);
  rig.waiterProps.visible = true;
  rig.body.rotation.y = Math.PI / 2; // facing +x along the wire, as the renderer sets it
  rig.root.updateMatrixWorld(true);
  const boxOf = (o: THREE.Object3D) => {
    const b = new THREE.Box3();
    for (const m of meshes(o)) if (m.name !== '__outline') b.union(new THREE.Box3().setFromObject(m));
    return b;
  };
  const all = boxOf(rig.root);
  // Head, helmet and bowler: every vertex above the shoulders (world space, rig root at 0).
  const headPts: THREE.Vector3[] = [];
  for (const m of meshes(rig.body)) {
    if (m.name === '__outline') continue;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (v.y > 2.2) headPts.push(v);
    }
  }

  it('keeps its measured rider numbers in step with the rig', () => {
    expect(new THREE.Box3().setFromObject(rig.rearWheel).min.y).toBeCloseTo(RIDER_WHEEL_BOTTOM, 2);
    expect(all.max.y).toBeCloseTo(RIDER_HAT_TOP, 1);
  });

  it('puts both tyres on top of the wire through the whole pedal stroke', () => {
    for (let a = 0; a < Math.PI; a += 0.2) {
      const tyre = tightropeRiderY(a) + RIDER_WHEEL_BOTTOM;
      expect(Math.abs(tyre - (tightropeSagY(a) + TIGHTROPE_WIRE_R))).toBeLessThan(0.01);
    }
    // Positive baseline: the old fixed root (1.45) floated the tyres half a unit over the wire.
    expect(1.45 + RIDER_WHEEL_BOTTOM - (tightropeSagY(0) + TIGHTROPE_WIRE_R)).toBeGreaterThan(0.4);
  });

  const TRAY_R = 1.1; // tray 1.06 + rim tube
  /** Smallest gap between the tray's underside and the head (rig-root space) at platter lean `rz`; < 0 = they overlap. */
  const trayGap = (pivotAboveRoot: number, px: number, rz: number) => {
    let gap = Infinity;
    for (const v of headPts) {
      if (Math.abs(v.x - px) > TRAY_R * Math.cos(rz)) continue; // past the rim: nothing overhead
      gap = Math.min(gap, pivotAboveRoot + (v.x - px) * Math.tan(rz) - 0.07 / Math.cos(rz) - v.y);
    }
    return gap;
  };

  it('holds the platter clear of the head at full lean either way', () => {
    const maxLean = PLATTER_LEAN + PLATTER_JIGGLE_MAX;
    expect(headPts.length).toBeGreaterThan(50);
    for (const rz of [-maxLean, 0, maxLean]) expect(trayGap(PLATTER_ABOVE_ROOT, PLATTER_X, rz)).toBeGreaterThan(0.02);
    // Positive baseline: the old pivot (0.78, 2.0 over the root) sat through the head even when level.
    expect(trayGap(3.45 - 1.45, 0.78, 0)).toBeLessThan(0);
  });
});
