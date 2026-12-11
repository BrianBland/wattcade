import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { EnemyId, LocaleId } from '../sim/types';
import { LOCALE_LOOK, luminance, moteMotion, stageIllumination } from '../render/lookdev';
import { buildLocaleStage } from '../render/locales';
import {
  TOON_PROGRAM_KEY,
  buildEnemyMesh,
  buildRiderRig,
  createMatFactory,
  disposeObject,
  poseRiderRig,
  setRiderExpression,
} from '../render/models';

const LOCALES = Object.keys(LOCALE_LOOK) as LocaleId[];

/** The light the stage used before per-locale looks: hemisphere 1.12 (#f2f8ff) + key 1.5 (#fff3dd). */
const ORIGINAL_LIGHT = 1.5 * luminance('#fff3dd') + 1.12 * luminance('#f2f8ff');

const ENEMIES: EnemyId[] = [
  'airplanes', 'ducks', 'dust_bunnies', 'balloon_animals', 'veggies', 'butts', 'clocks', 'boots', 'pins',
  'piggy_banks', 'vending', 'duckzilla', 'clutter_king', 'logs', 'paperwork', 'cheese', 'piranhas', 'sea_catch',
  'data_packets',
];

function toonMaterials(root: THREE.Object3D): THREE.MeshToonMaterial[] {
  const out = new Set<THREE.MeshToonMaterial>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
      if ((mat as THREE.MeshToonMaterial).isMeshToonMaterial) out.add(mat as THREE.MeshToonMaterial);
    }
  });
  return [...out];
}

describe('Spin-Fu look development', () => {
  it('gives every locale a look whose lighting stays near the original brightness', () => {
    expect(LOCALES.length).toBe(21);
    for (const id of LOCALES) {
      const ratio = stageIllumination(LOCALE_LOOK[id]) / ORIGINAL_LIGHT;
      expect(ratio, id).toBeGreaterThanOrEqual(0.74);
      expect(ratio, id).toBeLessThanOrEqual(1.1);
      expect(LOCALE_LOOK[id].exposure, id).toBeGreaterThan(0.9);
      expect(LOCALE_LOOK[id].motes.colors.length, id).toBe(3);
      expect(['fall', 'rise', 'hover']).toContain(moteMotion(LOCALE_LOOK[id].motes.kind));
    }
  });

  it('builds and animates every stage, rider and enemy on the one shared toon program', () => {
    const mats = createMatFactory();
    const scene = new THREE.Scene();
    const stage = buildLocaleStage(mats);
    scene.add(stage.root);
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 400);
    for (const isLinear of [false, true]) {
      for (const locale of LOCALES) {
        for (const t of [0, 0.5, 3.1]) {
          stage.update({ locale, isLinear, turntableAngle: t, propPop: 0, t, fever: t > 3, lastSpurt: false, scene });
          stage.sky.update(camera, t);
        }
      }
    }
    const rider = buildRiderRig('#2c82ff', mats);
    scene.add(rider.root);
    for (let i = 0; i < 16; i++) poseRiderRig(rider, (i / 16) * Math.PI * 2, i * 0.1, i / 16);
    for (const e of ['grin', 'effort', 'dizzy', 'cheer', 'grin'] as const) {
      setRiderExpression(rider, e);
      expect(Object.values(rider.mouths).filter((m) => m.visible)).toHaveLength(1);
    }
    for (const kind of ENEMIES) scene.add(buildEnemyMesh(kind, 0, mats));

    const toons = toonMaterials(scene);
    expect(toons.length).toBeGreaterThan(50);
    for (const m of toons) expect(m.customProgramCacheKey(), m.name || m.color.getHexString()).toBe(TOON_PROGRAM_KEY);

    disposeObject(rider.root);
    stage.dispose();
  });

  it('keeps the shoes clipped to the pedals through a full stroke', () => {
    const mats = createMatFactory();
    const rider = buildRiderRig('#ff3b7d', mats);
    const foot = new THREE.Vector3();
    const pedal = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      poseRiderRig(rider, (i / 24) * Math.PI * 2, 0, 0);
      rider.crankSet.rotation.x = (i / 24) * Math.PI * 2;
      rider.root.updateMatrixWorld(true);
      for (let s = 0; s < 2; s++) {
        rider.legs[s]!.foot.getWorldPosition(foot);
        rider.pedals[s]!.getWorldPosition(pedal);
        expect(Math.hypot(foot.y - pedal.y, foot.z - pedal.z), `leg ${s} at step ${i}`).toBeLessThan(0.12);
      }
    }
    disposeObject(rider.root);
  });
});
