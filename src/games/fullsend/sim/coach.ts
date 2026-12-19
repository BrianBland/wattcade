// Full Send's tips as Coach cues (src/shell/coach). The sim lists each lesson while its moment is on, and marks it
// learned when the rider does the thing (shown or not, so riders who already know retire it unseen); the shell's Coach
// decides whether the rider sees it. Pure and deterministic: it watches a per-tick view of the sim. No DOM, no rng.
import type { Button, CoachCue, ControlTarget } from '../../../contracts';

export type FsTipId = 'fork' | 'gears' | 'lean' | 'landing' | 'lift' | 'sky' | 'glide' | 'moon' | 'sea' | 'wind' | 'erg';
export const FS_TIP_IDS: readonly FsTipId[] = ['fork', 'gears', 'lean', 'landing', 'lift', 'sky', 'glide', 'moon', 'sea', 'wind', 'erg'];
/** Coach cue id for a tip ('fs.lean'). */
export const fsCueId = (tip: FsTipId) => `fs.${tip}`;
/** The tip a Full Send cue id names, or null for anything else. */
export const fsTipOf = (cueId: string | undefined): FsTipId | null => {
  const id = cueId?.startsWith('fs.') ? cueId.slice(3) : '';
  return (FS_TIP_IDS as readonly string[]).includes(id) ? id as FsTipId : null;
};

/**
 * Each lesson: the control the HUD pulses (none for tips about the world), and its priority. 3 = costs the ride now
 * (shown even with Tips: fewer). No `text`: the renderer's caution plate (GameRenderer.coach) is where Full Send words go.
 */
export const FS_TIPS: Record<FsTipId, { kind: CoachCue['kind']; priority: CoachCue['priority']; button?: ControlTarget }> = {
  fork: { kind: 'teach', priority: 1, button: 'dpad' },
  gears: { kind: 'nudge', priority: 3, button: 'shiftUpL' satisfies Button },
  lean: { kind: 'teach', priority: 2, button: 'dpad' },
  landing: { kind: 'nudge', priority: 2, button: 'dpad' },
  lift: { kind: 'teach', priority: 1 },
  sky: { kind: 'teach', priority: 2, button: 'b' },
  glide: { kind: 'nudge', priority: 3, button: 'left' },
  moon: { kind: 'teach', priority: 1 },
  sea: { kind: 'teach', priority: 1 },
  wind: { kind: 'teach', priority: 1 },
  erg: { kind: 'teach', priority: 2 },
};

/** How long `learned: true` stays listed so the shell's ~10 Hz Coach sees it. */
export const LEARNED_HOLD_S = 1.2;

export interface FsCoachTuning {
  /** On the sprint approach, a virtual gear below this is "not shifted up". */
  gear(): number;
  /** Bad landings since the last perfect one that bring the landing nudge back. */
  badLandings(): number;
  /** Lift above this (on the road) teaches what lift is for. */
  lift(): number;
}

/** What the coach reads from the sim each tick. */
export interface FsCoachView {
  t: number;
  phase: string;
  mode: string;
  /** Seconds since the last takeoff (meaningful while mode is 'hop'). */
  hopAge: number;
  tier: 'ground' | 'sky' | 'moon' | 'sea';
  toTier: string | null;
  plunging: boolean;
  gliding: boolean;
  tierT: number;
  lift: number;
  /** Rider lean input this tick (-1 back .. 1 forward). */
  lean: number;
  /** Running counts of perfect and bad landings this ride. */
  perfects: number;
  bads: number;
  jet: 'on' | 'weak' | null;
  wind: number;
  /** The rider's virtual gear, and whether shifting does anything (sim mode on this trainer). */
  gear: number;
  gearsWork: boolean;
  /** A fork's route choice is open on the road, and whether the rider pressed ◀ / ▶ in it. */
  forkOpen: boolean;
  forkPicked: boolean;
}

export class FsCoach {
  private prev: FsCoachView | null = null;
  private learnedUntil = new Map<FsTipId, number>();
  /** Per-moment latches: each approach, hop and fork counts as learned at most once. */
  private gearsDone = false; private leanDone = false; private forkDone = false;
  private badsSincePerfect = 0;
  private headwind = false;

  constructor(private T: FsCoachTuning) {}

  private learn(tip: FsTipId, t: number) { this.learnedUntil.set(tip, t + LEARNED_HOLD_S); }

  /** Watch one tick: the rising edges of the right thing become `learned`. */
  update(v: FsCoachView) {
    const p = this.prev, t = v.t;
    // gears: in a high enough gear at some point on each sprint approach
    if (v.phase !== 'approach') this.gearsDone = false;
    else if (!this.gearsDone && v.gearsWork && v.gear >= this.T.gear()) { this.gearsDone = true; this.learn('gears', t); }
    // lean: leaning during a hop (once per hop)
    if (v.mode !== 'hop' || (p && p.mode === 'hop' && v.hopAge < p.hopAge)) this.leanDone = false;
    if (v.mode === 'hop' && !this.leanDone && Math.abs(v.lean) > 0.3) { this.leanDone = true; this.learn('lean', t); }
    // landings: a perfect one is the lesson; bad ones since the last perfect bring the nudge back
    if (p && v.perfects > p.perfects) { this.badsSincePerfect = 0; this.learn('landing', t); }
    else if (p && v.bads > p.bads) this.badsSincePerfect += v.bads - p.bads;
    // fork: picking a route while it's open (once per fork)
    if (!v.forkOpen) this.forkDone = false;
    else if (!this.forkDone && v.forkPicked) { this.forkDone = true; this.learn('fork', t); }
    if (p) {
      if (p.toTier !== 'sky' && v.toTier === 'sky' && p.tier === 'ground') this.learn('lift', t); // launched into the sky
      if (v.tier === 'sky' && v.jet === 'on' && p.jet !== 'on') this.learn('sky', t); // jetting up to the rings
      if (v.gliding && !p.gliding) this.learn('glide', t);
      if (p.tier === 'moon' && (v.tier !== 'moon' || (v.toTier && !p.toTier))) this.learn('moon', t); // rode a moon visit out
      if (p.tier === 'sea' && v.tier !== 'sea') this.learn('sea', t); // breached back up
      if (p.phase === 'effort' && v.phase !== 'effort' && !v.gearsWork) this.learn('erg', t); // rode an ERG sprint out
    }
    if (v.wind < -0.3) this.headwind = true;
    else if (this.headwind && v.wind > -0.1) { this.headwind = false; this.learn('wind', t); } // rode a headwind out
    this.prev = v;
  }

  /** Is this tip's moment on (before learning)? */
  private wants(tip: FsTipId, v: FsCoachView): boolean {
    switch (tip) {
      case 'fork': return v.forkOpen && !v.forkPicked && v.mode === 'road'; // in the air ◀ ▶ lean
      case 'gears': return v.phase === 'approach' && v.gearsWork && v.gear < this.T.gear();
      case 'lean': return v.mode === 'hop' && v.hopAge > 0.5 && !v.toTier && !this.leanDone;
      case 'landing': return v.mode === 'hop' && v.hopAge > 0.3 && !v.toTier && this.badsSincePerfect >= Math.max(1, this.T.badLandings());
      case 'lift': return v.tier === 'ground' && !v.toTier && v.lift > this.T.lift();
      case 'sky': return v.tier === 'sky' && !v.toTier && v.jet !== 'on';
      case 'glide': return v.plunging && !v.gliding && v.tierT > 0.3;
      case 'moon': return v.tier === 'moon' && !v.toTier;
      case 'sea': return v.tier === 'sea' && !v.toTier;
      case 'wind': return v.wind < -0.3;
      case 'erg': return v.phase === 'effort' && !v.gearsWork; // ERG-only trainer: at GO the target jumps on its own
    }
  }

  /** `hud().cues`: lessons just learned, then the ones whose moment is on. */
  cues(v: FsCoachView): CoachCue[] {
    const out: CoachCue[] = [];
    for (const tip of FS_TIP_IDS) {
      const d = FS_TIPS[tip], id = fsCueId(tip);
      if (v.t < (this.learnedUntil.get(tip) ?? -Infinity)) out.push({ id, kind: d.kind, priority: d.priority, learned: true });
      else if (this.wants(tip, v)) out.push({ id, kind: d.kind, priority: d.priority, show: d.button ? { button: d.button } : {} });
    }
    return out;
  }
}
