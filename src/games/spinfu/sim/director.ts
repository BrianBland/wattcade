// Endless game-show workout director: paces warm-up, contrasting intensity Acts, bosses, and recovery waves.
// Pure deterministic logic (uses provided rng); zero DOM/Three imports.
import { PAIRING_BY_ID, pairingsForClass, ROSTER } from './roster';
import type { WavePairing, WeightClass } from './types';

export interface DirectorState {
  inWarmup: boolean;
  warmupStep: number;
  actIndex: number;
  actStep: number;
  recentIds: string[];
  recentModes: string[];
}

/**
 * Each endless Episode ("Act") is a structured cycling block alternating high-dopamine
 * hard efforts (25–42s) with longer steady/recovery waves (45–80s), showcasing all 4
 * Spin-Fu gameplay modes (Orbit, Front-Wheel Conveyor, Alligator Chomp, Harbor Winch):
 *   Act A: Sprint (Conveyor/Gator) -> Feather -> Heavy (Winch/Bowling/Salmon) -> Cruise -> Swarm -> Boss -> Feather
 *   Act B: Swarm -> Cruise -> Heavy -> Feather -> Sprint -> Boss -> Feather
 */
const ACT_PATTERNS: readonly (readonly WeightClass[])[] = [
  ['sprint', 'feather', 'heavy', 'cruise', 'swarm', 'boss', 'feather'],
  ['swarm', 'cruise', 'heavy', 'feather', 'sprint', 'boss', 'feather'],
];

const WARMUP_CLASSES: readonly WeightClass[] = ['feather', 'cruise'];

export function createDirectorState(): DirectorState {
  return {
    inWarmup: true,
    warmupStep: 0,
    actIndex: 0,
    actStep: 0,
    recentIds: [],
    recentModes: [],
  };
}

export interface NextWavePick {
  pairing: WavePairing;
  durationS: number;
  episodeNumber: number;
}

/** Pick the next wave pairing and duration, mutating `state` deterministically via `rng`. */
export function pickNextWave(
  state: DirectorState,
  rng: () => number,
  durationScale = 1,
  forcedPairingId?: string,
): NextWavePick {
  let pairing: WavePairing | undefined;

  if (forcedPairingId && PAIRING_BY_ID[forcedPairingId]) {
    pairing = PAIRING_BY_ID[forcedPairingId];
  } else {
    let wantClass: WeightClass;
    const isWarmupPick = state.inWarmup;
    if (state.inWarmup) {
      wantClass = WARMUP_CLASSES[state.warmupStep] ?? 'feather';
      state.warmupStep++;
      if (state.warmupStep >= WARMUP_CLASSES.length) {
        state.inWarmup = false;
      }
    } else {
      const pattern = ACT_PATTERNS[state.actIndex % ACT_PATTERNS.length]!;
      wantClass = pattern[state.actStep] ?? 'cruise';
      state.actStep++;
      if (state.actStep >= pattern.length) {
        state.actStep = 0;
        state.actIndex++;
      }
    }

    const pool = pairingsForClass(wantClass);
    // Progressive FTUE disclosure: warmup waves stick to classic orbit steady/gold_rush acts
    // before Episode 1+ weaves in chill recovery breaks (Loading, Laundry, Vinyl DJ), double_time, mega_target, & factory siege!
    const pacedPool = isWarmupPick
      ? pool.filter((p) => p.mode === 'orbit' && (p.structure === 'steady' || p.structure === 'gold_rush'))
      : pool;
    const activePool = pacedPool.length > 0 ? pacedPool : pool;
    const fresh = activePool.filter((p) => !state.recentIds.includes(p.id));
    const baseCandidates = fresh.length > 0 ? fresh : activePool.length > 0 ? activePool : [...ROSTER];
    // Encourage structural mode variety without starving classic orbit stages!
    const lastMode = state.recentModes[state.recentModes.length - 1];
    const modeFresh = lastMode ? baseCandidates.filter((p) => (p.mode ?? 'orbit') !== lastMode) : baseCandidates;
    const candidates = modeFresh.length > 0 && rng() < 0.65 ? modeFresh : baseCandidates;
    pairing = candidates[Math.floor(rng() * candidates.length) % candidates.length]!;
  }

  state.recentIds.push(pairing.id);
  if (state.recentIds.length > 7) state.recentIds.shift();
  const pickedMode = pairing.mode ?? 'orbit';
  state.recentModes.push(pickedMode);
  if (state.recentModes.length > 2) state.recentModes.shift();

  // Slightly shorter first warm-up wave so the show gets into the action fast, then natural mixed lengths.
  const baseDur =
    pairing.durationMinS + rng() * (pairing.durationMaxS - pairing.durationMinS);
  const warmupFactor = state.inWarmup && state.warmupStep === 1 ? 0.78 : 1;
  const durationS = Math.max(15, Math.round(baseDur * warmupFactor * durationScale));

  return {
    pairing,
    durationS,
    episodeNumber: state.inWarmup ? 1 : state.actIndex + 1,
  };
}
