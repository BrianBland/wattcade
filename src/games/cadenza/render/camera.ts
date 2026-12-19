import * as THREE from 'three';
import type { Profile } from '../../../contracts';
import { isReducedMotion, motionScale } from '../../../core/feel';
import { LW, newFrame, type Frame, type Path } from './path';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Pure motion-comfort gate for Cadenza's camera FX (shake, FOV punches, screen flashes, chromatic aberration).
 * Honors both `profile.settings.reducedMotion` / OS `prefers-reduced-motion` (`motionScale`) and Cadenza's
 * in-game `reducedFlash` toggle.
 */
export function cameraMotionFx(o: {
  profile?: Readonly<Pick<Profile, 'settings'>> | null;
  reducedFlash: boolean;
  motion: number;
  traumaIntensity: number;
  roll: number;
  launchKick: number;
  drop: boolean;
  overdrive: boolean;
  bass: number;
}): { reduced: boolean; fx: number; shakeAmp: number; fov: number; flashScale: number; aberrScale: number } {
  const ms = motionScale(o.profile);
  const reduced = o.reducedFlash || isReducedMotion(o.profile);
  const fx = (reduced ? 0.35 : 1) * o.motion;
  const flashScale = ms === 0 || o.reducedFlash ? 0 : o.motion;
  const shakeAmp = o.traumaIntensity * 1.15 * ms * (o.reducedFlash ? 0.25 : 1) * o.motion;
  const fov = 70 + ((o.drop ? 7 : 0) + (o.overdrive ? 3 : 0) + 3 * o.bass * fx - 14 * o.roll + 16 * o.launchKick) * ms;
  const aberrScale = ms * fx;
  return { reduced, fx, shakeAmp, fov, flashScale, aberrScale };
}

/**
 * Extra vertical field of view (degrees) on a portrait screen: a fixed 70° vertical FOV leaves a phone only ~43°
 * across, all road. Opening it up shows the skyline beside and above the road (up to +16° at 9:16).
 */
export function portraitFovBoost(aspect: number): number {
  return Number.isFinite(aspect) && aspect < 1 ? Math.min(16, (1 - aspect) * 36) : 0;
}

/**
 * Maximum downward tangent (`-craftUp / craftFwd`) allowed for the craft in camera view space.
 * Keeps the ship cleanly above the bottom shell HUD inset even on steep climbs and tight banked helices,
 * while leaving flat/straight framing untouched (`~0.24`).
 */
export const MAX_CRAFT_DROP_TAN = 0.27;
export const MAX_LAUNCH_DROP_TAN = 0.24;

export interface ChaseCameraScratch {
  fr: Frame;
  back: Frame;
  ahead: Frame;
  craftPos: THREE.Vector3;
  toCraft: THREE.Vector3;
  toLook: THREE.Vector3;
  viewF: THREE.Vector3;
  viewR: THREE.Vector3;
  viewU: THREE.Vector3;
}

export function createChaseCameraScratch(): ChaseCameraScratch {
  return {
    fr: newFrame(),
    back: newFrame(),
    ahead: newFrame(),
    craftPos: new THREE.Vector3(),
    toCraft: new THREE.Vector3(),
    toLook: new THREE.Vector3(),
    viewF: new THREE.Vector3(),
    viewR: new THREE.Vector3(),
    viewU: new THREE.Vector3(),
  };
}

/**
 * Pure, allocation-free chase-camera target solver.
 * Anchors the look target so concave-up climbs and tightly banked helices never push the ship
 * downward behind the bottom HUD inset.
 */
export function solveChaseCamera(
  path: Path,
  dCraft: number,
  shipX: number,
  roll: number,
  outPos: THREE.Vector3,
  outLook: THREE.Vector3,
  outUp: THREE.Vector3,
  sc: ChaseCameraScratch,
): void {
  path.at(dCraft, sc.fr);
  sc.craftPos.copy(sc.fr.p).addScaledVector(sc.fr.r, shipX * LW).addScaledVector(sc.fr.u, 0.9);

  path.at(dCraft - 9.5 + 3.5 * roll, sc.back);
  outPos.copy(sc.back.p).addScaledVector(sc.back.r, shipX * LW * 0.6).addScaledVector(sc.back.u, 4.6);

  // a launch roll looks further ahead and higher, so the stage's centrepiece stays in frame through the roll
  path.at(dCraft + 24 + 50 * roll, sc.ahead);
  outLook.copy(sc.ahead.p).addScaledVector(sc.ahead.r, shipX * LW * 0.3).addScaledVector(sc.ahead.u, 0.6 + 6 * roll);

  outUp.copy(sc.fr.u).lerp(WORLD_UP, 0.12).normalize();

  // Check how far below optical centre the craft projects in the camera's rolled vertical plane.
  sc.toLook.subVectors(outLook, outPos);
  const dL = sc.toLook.length();
  if (dL < 1e-4) return;
  sc.viewF.copy(sc.toLook).divideScalar(dL);
  sc.viewR.crossVectors(sc.viewF, outUp);
  if (sc.viewR.lengthSq() < 1e-6) return;
  sc.viewR.normalize();
  sc.viewU.crossVectors(sc.viewR, sc.viewF).normalize();

  sc.toCraft.subVectors(sc.craftPos, outPos);
  const craftFwd = sc.toCraft.dot(sc.viewF);
  const craftUp = sc.toCraft.dot(sc.viewU);
  // Skip near track start (p = 0 menu) where dCraft - 9.5 clamps to 0 and the camera sits directly above the ship.
  if (craftFwd <= 4.0) return;

  const maxDrop = roll > 0.05 ? MAX_LAUNCH_DROP_TAN : MAX_CRAFT_DROP_TAN;
  const minCraftUp = -maxDrop * craftFwd;
  if (craftUp < minCraftUp) {
    // Tilt look target down along camera up just enough to keep the craft framed above the HUD.
    const shift = (minCraftUp - craftUp) * (dL / craftFwd);
    outLook.addScaledVector(sc.viewU, -shift);
  }
}

/** The camera's resting look-down on flat road (rad). */
export const REST_PITCH = 0.12;
/** The camera's pitch (rad, negative looking down). */
export function cameraPitch(camera: THREE.Camera, scratch: THREE.Vector3) { return Math.asin(Math.max(-1, Math.min(1, camera.getWorldDirection(scratch).y))); }
