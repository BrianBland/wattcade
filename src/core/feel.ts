// Pure, deterministic game-feel & motion-comfort primitives shared across Wattcade sims and renderers.
// Zero DOM, zero Three.js, zero Preact, zero Math.random/Date.now.
import type { Profile, ProfileSettings, Seconds } from '../contracts';

/**
 * Resolve whether reduced motion is active for a rider.
 * True when the rider enables `settings.reducedMotion` in their profile OR when the OS/browser
 * reports `prefers-reduced-motion: reduce`.
 */
export function isReducedMotion(profile?: Readonly<Pick<Profile, 'settings'>> | Readonly<ProfileSettings> | null): boolean {
  const settings = profile && 'settings' in profile ? profile.settings : profile;
  if (settings?.reducedMotion === true) return true;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return true;
  }
  return false;
}

/** Motion intensity multiplier (`0` when reduced motion is enabled, `1` otherwise). */
export function motionScale(profile?: Readonly<Pick<Profile, 'settings'>> | Readonly<ProfileSettings> | null): number {
  return isReducedMotion(profile) ? 0 : 1;
}

/** Crisp hitstop freeze-frame timer for heavy impacts. */
export interface Hitstop {
  trigger(seconds: Seconds): void;
  tick(dt: Seconds): boolean;
  remaining(): Seconds;
  reset(): void;
}

export function createHitstop(): Hitstop {
  let rem = 0;
  return {
    trigger(seconds: Seconds) {
      if (seconds > rem) rem = seconds;
    },
    tick(dt: Seconds): boolean {
      if (rem <= 0) return false;
      rem = Math.max(0, rem - Math.max(0, dt));
      return true;
    },
    remaining: () => rem,
    reset() {
      rem = 0;
    },
  };
}

/**
 * Quadratic trauma-based camera shake state (`intensity = trauma^2`).
 * Small jolts stay subtle while climax hits punch hard, automatically zeroing when `reducedMotion` is enabled.
 */
export interface TraumaShake {
  add(amount: number): void;
  tick(dt: Seconds): void;
  trauma(): number;
  intensity(scale?: number): number;
  reset(): void;
}

export function createTrauma(decayPerSec = 1.8): TraumaShake {
  let tr = 0;
  return {
    add(amount: number) {
      if (amount > 0) tr = Math.min(1, tr + amount);
    },
    tick(dt: Seconds) {
      tr = Math.max(0, tr - Math.max(0, dt) * decayPerSec);
    },
    trauma: () => tr,
    intensity(scale = 1): number {
      return tr * tr * Math.max(0, scale);
    },
    reset() {
      tr = 0;
    },
  };
}

/** Volume-preserving horizontal stretch companion (`sx = sz = 1 / sqrt(sy)` so `sx * sy * sz ≈ 1`). */
export function volumePreservingXZ(sy: number, minSy = 0.28): number {
  return 1 / Math.sqrt(Math.max(minSy, sy));
}

/** Underdamped harmonic squash-and-stretch spring (1.0 = resting height). */
export interface SquashSpring {
  value: number;
  velocity: number;
  impulse(dv: number): void;
  squashTo(value: number, velocity?: number): void;
  step(dt: Seconds): number;
  xz(): number;
  reset(): void;
}

export function createSpring(stiffness = 215, damping = 13.5, min = 0.45, max = 1.48): SquashSpring {
  let value = 1;
  let velocity = 0;
  return {
    get value() {
      return value;
    },
    set value(v: number) {
      value = Math.max(min, Math.min(max, v));
    },
    get velocity() {
      return velocity;
    },
    set velocity(v: number) {
      velocity = v;
    },
    impulse(dv: number) {
      velocity += dv;
    },
    squashTo(v: number, dv = 0) {
      value = Math.max(min, Math.min(max, v));
      velocity = dv;
    },
    step(dt: Seconds): number {
      const clampedDt = Math.max(0, Math.min(0.1, dt));
      velocity += ((1 - value) * stiffness - velocity * damping) * clampedDt;
      value = Math.max(min, Math.min(max, value + velocity * clampedDt));
      return value;
    },
    xz: () => volumePreservingXZ(value),
    reset() {
      value = 1;
      velocity = 0;
    },
  };
}
