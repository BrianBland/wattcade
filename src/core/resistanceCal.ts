// Reusable log-space FTMS trainer resistance calibrator for cadence-driven cycling games.
// Pure math; no DOM, no Three.js, no RNG.
//
// In FTMS resistance mode, `levelPct` sets brake torque rather than target watts. Different trainers
// and rider FTPs produce different watts at the same level%, and watts rise super-linearly with cadence:
//   ftpFraction ≈ k · levelPct · (rpm / REF_RPM)^alpha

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
 * Resistance levelPct (0.5% increments) that lands at `targetFtp` when the rider spins at `cueRpm`,
 * clamped to optional `[lo, hi]` bounds intersected with `t.minLevelPct..t.maxLevelPct`.
 */
export function levelForTarget(
  targetFtp: number,
  cueRpm: number,
  k: number,
  bounds?: readonly [number, number],
  t: CalibTuning = DEFAULT_CALIB,
): number {
  const denom = Math.max(1e-4, k * Math.pow(Math.max(45, cueRpm) / REF_RPM, t.alpha));
  const raw = targetFtp / denom;
  const lo = bounds ? Math.max(t.minLevelPct, bounds[0]) : t.minLevelPct;
  const hi = bounds ? Math.min(t.maxLevelPct, bounds[1]) : t.maxLevelPct;
  const clamped = Math.max(lo, Math.min(hi, raw));
  return Math.round(clamped * 2) / 2;
}
