import { createTrauma, damp } from '../../../core/feel';
import type { Drive } from '../sim/drive';

export interface CameraFeelInput {
  dt: number;
  t: number;
  hangar: boolean;
  /** Route curvature * speed (rad/s). */
  turn: number;
  dip: number;
  fov: number;
  tilt: number;
  bar: number;
  arctic: boolean;
  driveLevel: Drive;
  /** 1 normally, 0 when reducedMotion is active. */
  motionScale: number;
  /** Tunable camera shake multiplier (0 = disabled). */
  shakeScale: number;
}

export interface CameraFeelState {
  turnRoll: number;
  lift: number;
  fovAdd: number;
  tilt: number;
  blizzard: number;
  barBobY: number;
  barBobZ: number;
  shakeX: number;
  shakeY: number;
  bloomPulse: number;
}

/**
 * Pure, frame-rate-independent camera smoothing and quadratic impact trauma for Sprocket Squadron.
 * Zero Three.js or DOM imports so unit tests can verify reduced-motion suppression and FPS parity directly.
 */
export function createCameraFeel() {
  const trauma = createTrauma(2.1);
  let turnRoll = 0;
  let lift = 0;
  let fovAdd = 0;
  let tilt = 0;
  let blizzard = 0;
  let initialized = false;

  return {
    impulse(amount: number) {
      trauma.add(amount);
    },
    trauma: () => trauma.trauma(),
    reset() {
      trauma.reset();
      turnRoll = 0; lift = 0; fovAdd = 0; tilt = 0; blizzard = 0;
      initialized = false;
    },
    step(input: CameraFeelInput): CameraFeelState {
      const dt = Math.max(0, Math.min(0.1, input.dt));
      const m = Math.max(0, Math.min(1, input.motionScale));
      const shakeAmp = Math.max(0, input.shakeScale) * m;
      trauma.tick(dt);

      const wantRoll = input.hangar ? 0 : input.turn * 2.2 * m;
      const wantLift = input.hangar ? 0 : input.dip * m;
      const wantFov = input.hangar ? 0 : input.fov * m;
      const wantTilt = input.hangar ? 0 : input.tilt * m;
      const gust = 0.12 * (0.5 + 0.5 * Math.sin(input.t * 0.37) * Math.sin(input.t * 0.13 + 1));
      const wantBlizzard = input.arctic && !input.hangar
        ? Math.min(1, 0.35 + (input.driveLevel === 'burn' ? 0.55 : input.driveLevel === 'push' ? 0.3 : 0) + gust)
        : 0;

      if (!initialized) {
        turnRoll = wantRoll;
        lift = wantLift;
        fovAdd = wantFov;
        tilt = wantTilt;
        blizzard = wantBlizzard;
        initialized = true;
      } else {
        // Exponential damping rates matched to the original 60fps feel, now frame-rate independent.
        turnRoll = damp(turnRoll, wantRoll, 2.4, dt);
        lift = damp(lift, wantLift, 2.2, dt);
        fovAdd = damp(fovAdd, wantFov, 2.2, dt);
        tilt = damp(tilt, wantTilt, 2.2, dt);
        blizzard = damp(blizzard, wantBlizzard, 0.5, dt);
      }

      const intensity = trauma.intensity(shakeAmp);
      const shakeX = intensity > 0 ? (Math.sin(input.t * 47.3) * 0.7 + Math.cos(input.t * 29.1) * 0.3) * 2.6 * intensity : 0;
      const shakeY = intensity > 0 ? (Math.cos(input.t * 53.7) * 0.7 + Math.sin(input.t * 31.4) * 0.3) * 2.0 * intensity : 0;

      return {
        turnRoll,
        lift,
        fovAdd,
        tilt,
        blizzard,
        barBobY: input.bar * 0.45 * m,
        barBobZ: input.bar * 0.3 * m,
        shakeX,
        shakeY,
        bloomPulse: input.bar * m,
      };
    },
  };
}
