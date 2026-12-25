// Pure, deterministic game-feel & motion-comfort primitives shared across Wattcade sims and renderers.
// Zero DOM, zero Three.js, zero Preact, zero Math.random/Date.now.
import type { Profile, ProfileSettings, Seconds } from '../contracts';

export function isReducedMotion(profile?: Readonly<Pick<Profile, 'settings'>> | Readonly<ProfileSettings> | null): boolean {
  const settings = profile && 'settings' in profile ? profile.settings : profile;
  if (settings?.reducedMotion === true) return true;
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return true;
  }
  return false;
}

export function motionScale(profile?: Readonly<Pick<Profile, 'settings'>> | Readonly<ProfileSettings> | null): number {
  return isReducedMotion(profile) ? 0 : 1;
}

/** Crisp hitstop freeze-frame timer for heavy impacts. */
export interface Hitstop {
  trigger(seconds: Seconds): void;
  tick(dt: Seconds): boolean;
  remaining(): Seconds;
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
  };
}

/**
 * Quadratic trauma-based camera shake state (`intensity = trauma^2`).
 * Small jolts stay subtle while climax hits punch hard, automatically zeroing when `reducedMotion` is enabled.
 */
interface TraumaShake {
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
interface SquashSpring {
  readonly value: number;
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

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
/** 3u^2 - 2u^3 with u clamped to 0..1. */
export const ease = (u: number): number => { const k = clamp01(u); return k * k * (3 - 2 * k); };
export const smoothstep = (a: number, b: number, x: number): number => ease((x - a) / (b - a));
export const fract = (v: number): number => v - Math.floor(v);

/**
 * Frame-rate-independent exponential damping from `current` toward `target`.
 * Equivalent to `lerp(current, target, 1 - exp(-rate * dt))`, avoiding frame-rate-dependent `dt * k` smoothing.
 */
export function damp(current: number, target: number, rate: number, dt: Seconds): number {
  if (!Number.isFinite(current) || !Number.isFinite(target)) return Number.isFinite(target) ? target : 0;
  if (!(rate > 0) || !(dt > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

/** Distance from (px, py) to the segment (ax, ay)-(bx, by). */
export function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  const k = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2)) : 0;
  return Math.hypot(px - ax - vx * k, py - ay - vy * k);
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
