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
  playCounts: Record<string, number>;
}

/**
 * Each endless Episode ("Act") is a structured cycling block alternating high-dopamine
 * hard efforts (26–42s) with longer steady/recovery waves (44–78s).
 * Boss finales fire once every 2 Acts (~10–12 min) so bosses feel special and never repeat excessively in a 45m ride:
 *   Act A: Sprint -> Feather -> Heavy -> Cruise -> Swarm -> Feather
 *   Act B: Cruise -> Heavy -> Feather -> Sprint -> Swarm -> Boss
 */
const ACT_PATTERNS: readonly (readonly WeightClass[])[] = [
  ['sprint', 'feather', 'heavy', 'cruise', 'swarm', 'feather'],
  ['cruise', 'heavy', 'feather', 'sprint', 'swarm', 'boss'],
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
    playCounts: {},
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
    // before Episode 1+ weaves in chill recovery breaks, twists, factory siege, tightrope, slingshot, & piano hoist!
    const pacedPool = isWarmupPick
      ? pool.filter((p) => p.mode === 'orbit' && (p.structure === 'steady' || p.structure === 'gold_rush'))
      : pool;
    const activePool = pacedPool.length > 0 ? pacedPool : pool.length > 0 ? pool : [...ROSTER];

    // True per-class least-played shuffle bag: every stage in a class plays before any repeats!
    const lastId = state.recentIds[state.recentIds.length - 1];
    const nonImmediate = activePool.filter((p) => p.id !== lastId);
    const eligible = nonImmediate.length > 0 ? nonImmediate : activePool;
    let minPlays = Infinity;
    for (const p of eligible) {
      const c = state.playCounts[p.id] ?? 0;
      if (c < minPlays) minPlays = c;
    }
    const leastPlayed = eligible.filter((p) => (state.playCounts[p.id] ?? 0) === minPlays);
    const notRecent = leastPlayed.filter((p) => !state.recentIds.includes(p.id));
    const bag = notRecent.length > 0 ? notRecent : leastPlayed;

    // Break ties within the least-played bag by contrasting against the previous mode (never skews repeat counts!).
    const lastMode = state.recentModes[state.recentModes.length - 1];
    const modeFresh = lastMode ? bag.filter((p) => (p.mode ?? 'orbit') !== lastMode) : bag;
    const candidates = modeFresh.length > 0 ? modeFresh : bag;
    pairing = candidates[Math.floor(rng() * candidates.length) % candidates.length]!;
  }

  state.playCounts[pairing.id] = (state.playCounts[pairing.id] ?? 0) + 1;
  state.recentIds.push(pairing.id);
  if (state.recentIds.length > 12) state.recentIds.shift();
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
