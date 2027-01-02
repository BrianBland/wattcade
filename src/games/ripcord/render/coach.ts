// Coach chips: one short line at a time (≤ 24 characters), triggered by what the rider has or hasn't
// done yet, never by the clock. Each lesson retires for the rest of the ride once it is learned.

import type { V8View } from '../sim/v8';

type CoachTopic = 'rip' | 'cast' | 'roll' | 'match' | 'heat' | 'ease' | 'wild';
export type CoachChip = { text: string; topic: CoachTopic };
/** The few snapshot fields the coach reads (optional ones may be absent in tests). */
type CoachView = {
  t: number;
  pending?: boolean;
  ready?: boolean;
  shadow?: number;
  reserves?: number;
  lastSlot?: number;
  warning?: string;
  /** The Demand, the sockets and the load (sim/v8.ts). */
  v8: V8View;
  /** Something with the rider's full attention (an offer or a push). Chips stay quiet. */
  busy?: boolean;
};
export const COACH_MAX = 24;
/** Seconds a line stands before it gives the slot back. */
const LESSON_S = 12;
/** One not yet learned comes back after this rest, and is said this many times a ride at most. */
const REST_S = 90,
  SAYINGS = 3;
export const COACH_TEXT = {
  roll: 'Tap a letter to reroll',
  cast: 'R paddle: cast the Rite',
  rip: 'Ease off to rip',
  match: "Match the zone's soul",
  heat: 'Heavy souls cost watts',
  ease: 'L paddle eases the load',
  wild: 'Wild: next roll matches',
} as const satisfies Record<CoachTopic, string>;

export function createCoach() {
  let rolled = false,
    cast = false,
    ripped = false;
  let wasPending = false,
    wasReady = false;
  // The load's lessons: two sockets on the Demand, a load ridden to its top, an ease, a wild spent.
  const learnt = { match: false, heat: false, ease: false, wild: false };
  let wilds = 0,
    shownAt = -1,
    shown: CoachTopic | null = null;
  const lesson = (s: CoachView, v: V8View): CoachChip | null => {
    const x = v.strain;
    if (v.demand && rolled && v.sockets.filter((k) => k.affinity === 'aligned').length >= 2) learnt.match = true;
    if (x.target > 0 && x.applied >= x.target) learnt.heat = true;
    if (x.slack) learnt.ease = learnt.heat = true;
    // A loaded hand is its own answer to the sigil: nothing to teach there.
    if (x.loaded > 0) learnt.match = true;
    if (v.wilds < wilds) learnt.wild = true;
    wilds = v.wilds;
    // Each line also retires once it has stood for LESSON_S: the stage's clock and next suits live in this slot.
    if (shown && s.t - shownAt > LESSON_S) learnt[shown as keyof typeof learnt] = true;
    const say = (topic: keyof typeof learnt): CoachChip => {
      if (shown !== topic) [shown, shownAt] = [topic, s.t];
      return { text: COACH_TEXT[topic], topic };
    };
    // (under a load the rider is dropping, the way out outranks every other line)
    if (x.slip > 0.25 && !learnt.ease) return say('ease');
    if (s.busy) return null;
    if (x.target > 0 && !learnt.heat) return say('heat');
    if (v.wilds > 0 && !learnt.wild) return say('wild');
    if (rolled && !learnt.match && v.demand && (s.reserves ?? 0) > 0) return say('match');
    shown = null;
    return null;
  };
  const told = new Map<CoachTopic, { at: number; n: number }>();
  /** Whether a line may stand now: LESSON_S up, REST_S away, SAYINGS times. */
  const due = (topic: CoachTopic, t: number) => {
    const was = told.get(topic);
    if (was && t >= was.at && t - was.at < LESSON_S) return true;
    if (was && ((t >= was.at && t - was.at < LESSON_S + REST_S) || was.n >= SAYINGS)) return false;
    told.set(topic, { at: t, n: (was?.n ?? 0) + 1 });
    return true;
  };
  return {
    /** Call once per rendered frame with the latest snapshot. */
    next(s: CoachView): CoachChip | null {
      // Learn from transitions: a reroll, a spent charge, a finished release.
      // lastSlot only turns non-negative through a reroll, so it also covers a renderer mounted mid-ride.
      if ((s.lastSlot ?? -1) >= 0) rolled = true;
      if (wasReady && !s.ready && (s.shadow ?? 1) < 0.2) cast = true;
      if (wasPending && !s.pending) ripped = true;
      wasPending = !!s.pending;
      wasReady = !!s.ready;
      if (s.pending && !ripped) return { text: COACH_TEXT.rip, topic: 'rip' };
      const load = lesson(s, s.v8);
      if (load) return load;
      if (s.busy) return null;
      if (s.ready && !cast && due('cast', s.t)) return { text: COACH_TEXT.cast, topic: 'cast' };
      if (!rolled && (s.reserves ?? 0) > 0 && !s.warning && due('roll', s.t)) return { text: COACH_TEXT.roll, topic: 'roll' };
      return null;
    },
  };
}
export type Coach = ReturnType<typeof createCoach>;
