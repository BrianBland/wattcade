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
  /** Deterministic multi-frequency shake offset in [-1, 1] scaled by `intensity(scale)` (zero when `scale === 0`). */
  offset(timeS: Seconds, scale?: number): { x: number; y: number; z: number };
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
    offset(timeS: Seconds, scale = 1): { x: number; y: number; z: number } {
      const amp = tr * tr * Math.max(0, scale);
      if (amp <= 0 || !Number.isFinite(timeS)) return { x: 0, y: 0, z: 0 };
      return {
        x: amp * Math.sin(timeS * 47.3 + 0.4),
        y: amp * Math.cos(timeS * 39.7 + 1.1),
        z: amp * Math.sin(timeS * 53.1 + 2.3),
      };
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

/**
 * Frame-rate-independent exponential damping from `current` toward `target`.
 * Equivalent to `lerp(current, target, 1 - exp(-rate * dt))`, avoiding frame-rate-dependent `dt * k` smoothing.
 */
export function damp(current: number, target: number, rate: number, dt: Seconds): number {
  if (!Number.isFinite(current) || !Number.isFinite(target)) return Number.isFinite(target) ? target : 0;
  if (!(rate > 0) || !(dt > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/**
 * Fast light smoothing for instantaneous `bike.raw.cadence` (default time constant 0.35 s).
 * Bridges single-packet BLE dips without the 3 s lag of `bike.cadence3s` during ERG bursts or rhythm gates.
 */
export function fastCadence(prev: number, rawCadence: number, dt: Seconds, tauS = 0.35): number {
  const target = Number.isFinite(rawCadence) ? Math.max(0, rawCadence) : 0;
  const start = Number.isFinite(prev) ? Math.max(0, prev) : target;
  return damp(start, target, 1 / Math.max(1e-3, tauS), dt);
}
