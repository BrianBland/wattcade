// Calibrated trainer resistance model for Spin-Fu. Pure math; no DOM, no rng.
//
// In FTMS resistance mode, `levelPct` sets brake torque rather than target watts. Different trainers
// and rider FTPs produce different watts at the same level%, and watts rise super-linearly with cadence:
//   ftpFraction ≈ k · levelPct · (rpm / REF_RPM)^alpha
//
// We start from a sensible prior `k0` and smoothly refine `k` in log-space whenever the rider pedals
// steadily, so light weapons (daggers/fans) genuinely spin freely at 95–115 RPM while heavy weapons
// (bowling ball/salmon/mallet) genuinely deliver chewy climbing resistance at 60–72 RPM.
import type { WeightClass } from './types';

export interface CalibTuning {
  /** Reference levelPct that produces REF_FTP at REF_RPM before learning. */
  priorLevelPct: number;
  /** Cadence exponent (typically 1.35..1.6 on fluid/magnetic smart trainers). */
  alpha: number;
  /** EMA time constant in seconds for updating k. */
  tauS: number;
  minLevelPct: number;
  maxLevelPct: number;
}

export const REF_RPM = 85;
export const REF_FTP = 0.78;

export const DEFAULT_CALIB: CalibTuning = {
  priorLevelPct: 26,
  alpha: 1.45,
  tauS: 18,
  minLevelPct: 6,
  maxLevelPct: 82,
};

/** Per-class clamps so weight classes always remain physically distinct even mid-calibration. */
const CLASS_BOUNDS: Record<WeightClass, [number, number]> = {
  feather: [6, 26],
  swarm: [10, 34],
  cruise: [16, 48],
  heavy: [32, 78],
  sprint: [24, 66],
  boss: [28, 74],
};

/** Initial k implied by `priorLevelPct` producing `REF_FTP` at `REF_RPM`. */
export function priorK(t: CalibTuning = DEFAULT_CALIB): number {
  return REF_FTP / Math.max(1, t.priorLevelPct);
}

/** True when a sample is clean enough to update the trainer response curve. */
export function canObserve(
  levelPct: number,
  cadence: number,
  ftpFraction: number,
  steadyS: number,
): boolean {
  return steadyS >= 3.5 && levelPct >= 4 && cadence >= 42 && cadence <= 132 && ftpFraction > 0.18 && ftpFraction < 2.2;
}

/** Log-space EMA update of k, clamped within [k0/3.5, k0*3.5] to reject sensor glitches. */
export function observeK(
  k: number,
  k0: number,
  levelPct: number,
  cadence: number,
  ftpFraction: number,
  dt: number,
  t: CalibTuning = DEFAULT_CALIB,
): number {
  const seen = ftpFraction / (levelPct * Math.pow(cadence / REF_RPM, t.alpha));
  if (!(seen > 0) || !Number.isFinite(seen)) return k;
  const a = 1 - Math.exp(-Math.max(0, dt) / Math.max(0.5, t.tauS));
  const next = Math.exp(Math.log(k) + (Math.log(seen) - Math.log(k)) * a);
  return Math.max(k0 / 3.5, Math.min(k0 * 3.5, next));
}

/**
 * Resistance levelPct that lands at `targetFtp` when the rider spins at `cueRpm`.
 * Notice how asking for high FTP at low cueRpm (heavy hammer: 1.05 FTP @ 66 RPM) naturally yields
 * a much higher brake level than asking for 0.80 FTP @ 106 RPM (thumbtacks)!
 */
export function levelForWave(
  targetFtp: number,
  cueRpm: number,
  weightClass: WeightClass,
  k: number,
  t: CalibTuning = DEFAULT_CALIB,
): number {
  const denom = Math.max(1e-4, k * Math.pow(Math.max(45, cueRpm) / REF_RPM, t.alpha));
  const raw = targetFtp / denom;
  const [lo, hi] = CLASS_BOUNDS[weightClass];
  const clamped = Math.max(Math.max(t.minLevelPct, lo), Math.min(Math.min(t.maxLevelPct, hi), raw));
  return Math.round(clamped * 2) / 2;
}
