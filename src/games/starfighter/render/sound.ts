import type { SfxName } from '../../../audio/sfx';
import type { SfSnapshot } from '../sim/types';

/** One shared-synth cue: `play(name, opts)`. */
export interface Cue { name: SfxName; vol: number; pitch?: number; priority?: boolean; minGapS?: number }

type CueSnap = Pick<SfSnapshot, 'phase' | 'upcoming' | 'drive' | 'effort' | 'boss' | 'bossIn' | 'charge' | 'coverLeft' | 'rejoinLeft' | 'gunLevel' | 'combo'>;

/** Kill-chain pitch: each kill in an unbroken combo steps up a major pentatonic (always consonant with the music),
 *  capped at a tenth above the base so long chains ring bright without turning shrill. */
const KILL_STEPS = [0, 2, 4, 7, 9, 12, 14, 16];
export function killPitch(combo: number): number {
  const i = Math.max(0, Math.min(KILL_STEPS.length - 1, Math.floor(combo) - 1));
  return 2 ** (KILL_STEPS[i] / 12);
}

/** Shortest kill chain whose loss is voiced. */
export const COMBO_LOSS_MIN = 3;

const novaReady = (s: CueSnap) => s.charge >= 100 && s.coverLeft <= 0 && s.rejoinLeft <= 0;

/** Ride-state cues between two consecutive snapshots (pure): every effort change and warning the status line
 *  shows is also heard, so the rider need not read the HUD mid-effort. Each fires once, on the change. */
export function rideCues(prev: CueSnap, cur: CueSnap): Cue[] {
  const out: Cue[] = [];
  if (cur.phase !== 'run' || prev.phase !== 'run') return out;
  // Heads-up: a push or burn was just announced (8 s ahead). Higher for a burn.
  const up = cur.upcoming, was = prev.upcoming;
  if (up && up.level !== 'cruise' && (!was || was.level !== up.level || up.left > was.left + 1))
    out.push({ name: 'uiWake', vol: 0.7, pitch: up.level === 'burn' ? 1.26 : 1, priority: true });
  // The change itself: a rising sweep into the effort, a soft chime when it lets go.
  if (cur.drive.level !== prev.drive.level) {
    if (cur.drive.level === 'burn') out.push({ name: 'overdrive', vol: 0.55, priority: true });
    else if (cur.drive.level === 'push') out.push({ name: prev.drive.level === 'burn' ? 'chime' : 'surge', vol: prev.drive.level === 'burn' ? 0.35 : 0.5, priority: true });
    else out.push({ name: 'chime', vol: 0.4 });
  }
  // Missed the ask past the grace: shots start to land.
  if (cur.drive.exposed && !prev.drive.exposed) out.push({ name: 'alarm', vol: 0.5, minGapS: 8 });
  if (cur.bossIn !== null && prev.bossIn === null) out.push({ name: 'siren', vol: 0.7, priority: true, minGapS: 5 });
  if (cur.boss && !prev.boss) out.push({ name: 'bossStart', vol: 0.5, priority: true });
  if (novaReady(cur) && !novaReady(prev)) out.push({ name: 'railReady', vol: 0.8, priority: true });
  // Over the ceiling: a gentle falling two-note ("ease off"), rate-limited so hovering at the line stays quiet.
  if (cur.effort.status === 'over' && prev.effort.status !== 'over') out.push({ name: 'uiBack', vol: 0.5, pitch: 0.75, minGapS: 6 });
  // Ship lost: a low horn calls the squadron to regroup; a bright rising pair when the rider rejoins the line.
  if (cur.rejoinLeft > 0 && prev.rejoinLeft <= 0) out.push({ name: 'horn', vol: 0.45, priority: true, minGapS: 4 });
  if (cur.rejoinLeft <= 0 && prev.rejoinLeft > 0) out.push({ name: 'equip', vol: 0.45, pitch: 1.12, priority: true });
  if (cur.gunLevel > prev.gunLevel) out.push({ name: 'upgrade', vol: 0.3 });
  // Kill chain broken (a chain worth losing): a short soft falling tick, rate-limited so a messy patch stays quiet.
  if (cur.combo === 0 && prev.combo >= COMBO_LOSS_MIN) out.push({ name: 'plop', vol: 0.3, pitch: 0.8, minGapS: 3 });
  return out;
}
