// Spin-Fu calibrated trainer resistance wrapper over Wattcade's shared core/resistanceCal.
// Pure math; no DOM, no RNG.
import {
  canObserve,
  DEFAULT_CALIB,
  levelForTarget,
  observeK,
  priorK,
  REF_FTP,
  REF_RPM,
  type CalibTuning,
} from '../../../core/resistanceCal';
import type { WeightClass } from './types';

export { canObserve, DEFAULT_CALIB, observeK, priorK, REF_FTP, REF_RPM, type CalibTuning };

/** Per-class clamps so weight classes always remain physically distinct even mid-calibration. */
const CLASS_BOUNDS: Record<WeightClass, readonly [number, number]> = {
  feather: [6, 26],
  swarm: [10, 34],
  cruise: [16, 48],
  heavy: [32, 78],
  sprint: [24, 66],
  boss: [28, 74],
};

/** Resistance levelPct that lands at `targetFtp` when the rider spins at `cueRpm`. */
export function levelForWave(
  targetFtp: number,
  cueRpm: number,
  weightClass: WeightClass,
  k: number,
  t: CalibTuning = DEFAULT_CALIB,
): number {
  return levelForTarget(targetFtp, cueRpm, k, CLASS_BOUNDS[weightClass], t);
}
