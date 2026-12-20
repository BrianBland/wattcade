import type { Objective, Pace, Segment, SetPieceId, Stage } from './types';

// Set-piece objectives (audit §4.2) as small state machines. Progress comes only from the ride
// cue (`on`, `settling`, `fix`) and the course segment the ride is already judging, never from
// bands of their own, so a rider on cue always succeeds. Pure: no ctx, no rng, no DOM.

/** What a completed unit does in the world (combat.ts acts on it). */
export type Link = 'bell' | 'shield' | 'cage' | 'floor' | 'pipe' | 'leap' | 'haul' | 'mirror' | 'swing' | 'span' | 'pane' | 'crack';
/** Which segments feed progress when the stage has none of the spec's own paces. */
type Fallback = 'any' | 'hard';
export type ObjectiveSpec = {
  verb: string; // ≤ 18 chars
  link: Link;
  /** `pool`: `units` × need seconds of on-cue time across eligible segments.
   *  `segments`: every eligible segment is one unit and needs its own on-cue time. */
  mode: 'pool' | 'segments';
  units: number;
  /** Default seconds of on-cue riding per unit (tunable `<piece>UnitS`). */
  unitS: number;
  paces?: readonly Pace[];
  fallback: Fallback;
  /** Partial progress resets when the rider drops off cue (outside the ride's settle grace). */
  continuous?: boolean;
  /** Progress pauses with a visible slip when the rider spins above the band's cap. */
  slip?: boolean;
};

const easyPaces: readonly Pace[] = ['easy', 'warm', 'float', 'vo2off'];

/** The thirteen objectives. `ferry`, `market` and `escape` ask nothing of the legs. */
export const objectiveSpecs: Partial<Record<SetPieceId, ObjectiveSpec>> = {
  bellyard: { verb: 'Jack the antennas', link: 'bell', mode: 'pool', units: 4, unitS: 6, fallback: 'any' },
  procession: {
    verb: 'Split shields',
    link: 'shield',
    mode: 'pool',
    units: 5,
    unitS: 5,
    paces: ['threshold'],
    fallback: 'hard',
    continuous: true,
  },
  kennel: { verb: 'Free the hounds', link: 'cage', mode: 'pool', units: 3, unitS: 6, paces: ['spin'], fallback: 'hard' },
  foundry: {
    verb: 'Swing the crane',
    link: 'floor',
    mode: 'pool',
    units: 5,
    unitS: 6,
    paces: ['grind'],
    fallback: 'hard',
    slip: true,
  },
  organ: { verb: 'Charge the coils', link: 'pipe', mode: 'segments', units: 2, unitS: 18, paces: ['vo2on'], fallback: 'hard' },
  rooftops: { verb: 'Leap the chasms', link: 'leap', mode: 'segments', units: 3, unitS: 5, paces: ['sprint'], fallback: 'hard' },
  counterweight: {
    verb: 'Haul the floors',
    link: 'haul',
    mode: 'segments',
    units: 4,
    unitS: 18,
    paces: ['over', 'under'],
    fallback: 'hard',
  },
  mirror: { verb: 'Smash holo panels', link: 'mirror', mode: 'pool', units: 6, unitS: 4, fallback: 'any' },
  censer: { verb: 'Pump the piston', link: 'swing', mode: 'pool', units: 4, unitS: 6, paces: ['pyramid'], fallback: 'any' },
  nave: { verb: 'Outrun the scrap', link: 'span', mode: 'pool', units: 4, unitS: 6, paces: ['ramp'], fallback: 'hard' },
  choir: {
    verb: 'Hold the signal',
    link: 'pane',
    mode: 'pool',
    units: 5,
    unitS: 5,
    paces: ['tempo'],
    fallback: 'any',
    continuous: true,
  },
  // Stubs for W2-A: a plain on-cue pool until the boss and elite phases exist.
  elite: { verb: 'Break the elite', link: 'crack', mode: 'pool', units: 3, unitS: 8, fallback: 'hard' },
  archbishop: { verb: 'Siege the temple', link: 'crack', mode: 'pool', units: 3, unitS: 8, fallback: 'hard' },
};

/** The cue fields an objective reads: exactly what ride.ts judged this frame. */
export type CueView = { on: boolean; settling: boolean; moving: boolean; fix: string };
export type ObjectiveEvent =
  | { type: 'unit'; index: number; link: Link }
  | { type: 'won' }
  | { type: 'missed' }
  | { type: 'slip' }
  | { type: 'fire'; index: number };

/** Segments of this stage that feed the objective (the spec's paces, else the fallback). */
export function eligibleSegments(stage: Stage, spec: ObjectiveSpec): readonly Segment[] {
  const own = spec.paces ? stage.segments.filter((s) => spec.paces!.includes(s.pace)) : stage.segments;
  if (own.length) return own;
  if (spec.fallback === 'any') return stage.segments;
  const hard = stage.segments.filter((s) => !easyPaces.includes(s.pace));
  return hard.length ? hard : stage.segments;
}

export type Machine = ReturnType<typeof createObjective>;

/**
 * One objective for one stage. `unitS` is the spec need (from tuning); `fill` caps the share of
 * the eligible time a unit may ask for, net of the ride's settle grace (`graceS`) at each segment
 * change, so every stage shape stays winnable on cue.
 */
export function createObjective(
  piece: SetPieceId,
  stage: Stage,
  spec: ObjectiveSpec,
  unitS: number,
  fill: number,
  graceS = 0,
) {
  const segs = eligibleSegments(stage, spec);
  const perSegment = spec.mode === 'segments' && segs.length > 0 && !!spec.paces?.some((p) => segs[0].pace === p);
  const units = perSegment ? segs.length : spec.units;
  const net = (s: Segment) => Math.max(s.len * 0.5, s.len - graceS);
  const total = segs.reduce((n, s) => n + net(s), 0);
  const segNeed = (s: Segment) => Math.min(unitS, net(s) * fill);
  const need = perSegment ? 0 : Math.max(0.5, Math.min(unitS, (total * fill) / units));
  let done = 0,
    partial = 0,
    banked = false, // per-segment: this segment's unit is already won
    state: Objective['state'] = 'idle',
    slipping = false,
    segIndex = -1,
    charged = 0,
    fired = 0;

  /** Eligible seconds left in the stage after `sec`. */
  function remaining(sec: number) {
    let left = 0;
    for (const s of segs) left += Math.max(0, s.at + s.len - Math.max(sec, s.at));
    return left;
  }
  function miss(out: ObjectiveEvent[]) {
    state = 'missed';
    out.push({ type: 'missed' });
    return out;
  }
  function tick(dt: number, sec: number, cue: CueView): ObjectiveEvent[] {
    const out: ObjectiveEvent[] = [];
    if (state === 'won' || state === 'missed') return out;
    const i = segs.findIndex((s) => sec + 1e-6 >= s.at && sec < s.at + s.len - 1e-6);
    const seg = i === -1 ? null : segs[i];
    if (perSegment && i !== segIndex) {
      if (segIndex !== -1 && !banked) return miss(out);
      partial = 0;
      banked = false;
    }
    segIndex = i;
    // Charged pipes fire in the OFF half after their ON half (release as payoff).
    if (spec.link === 'pipe' && fired < charged && !seg) out.push({ type: 'fire', index: fired++ });
    const wasSlipping = slipping;
    slipping = !!spec.slip && !!seg && cue.moving && cue.fix === 'Slow spin';
    if (slipping && !wasSlipping) out.push({ type: 'slip' });
    if (seg && cue.on && !slipping && !banked) {
      if (state === 'idle') state = 'active';
      partial += dt;
      const want = perSegment ? segNeed(seg) : need;
      if (partial >= want - 1e-9) {
        if (perSegment) {
          banked = true;
          partial = 0;
        } else partial -= want;
        out.push({ type: 'unit', index: done, link: spec.link });
        done++;
        if (spec.link === 'pipe') charged++;
        if (done >= units) {
          state = 'won';
          out.push({ type: 'won' });
          return out;
        }
      }
    } else if (seg && spec.continuous && !cue.on && !cue.settling && partial > 0) partial = 0;
    // Missed only once the rest of the stage cannot finish it, never on a guess.
    if (perSegment) {
      if (seg && !banked && seg.at + seg.len - sec + partial < segNeed(seg) - 1e-6) return miss(out);
    } else if (remaining(sec) + partial + 1e-6 < (units - done) * need) return miss(out);
    return out;
  }
  const seg0 = () => (segIndex >= 0 && !banked ? segs[segIndex] : null);
  function view(): Objective {
    const segPart = perSegment ? (seg0() ? partial / segNeed(seg0()!) : 0) : partial / need;
    const progress = state === 'won' ? 1 : Math.min(1, (done + Math.min(0.999, segPart)) / units);
    return {
      piece,
      verb: slipping ? 'Clutch slipped' : spec.verb,
      progress,
      count: [done, units],
      state,
    };
  }
  return {
    tick,
    view,
    units,
    get done() {
      return done;
    },
    get state() {
      return state;
    },
    /** The stage ended: fire charged pipes, and an unfinished objective is missed. */
    close(): ObjectiveEvent[] {
      const out: ObjectiveEvent[] = [];
      while (spec.link === 'pipe' && fired < charged) out.push({ type: 'fire', index: fired++ });
      if (state === 'idle' || state === 'active') miss(out);
      return out;
    },
  };
}
