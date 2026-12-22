// Coach chips: one short line at a time (≤ 24 characters), triggered by what the rider has or hasn't
// done yet, never by the clock. Each lesson retires for the rest of the ride once it is learned.
// A sim-provided `coach` string (SnapshotV3Extra) wins when present.

import type { V8View } from '../sim/v8';

export type CoachTopic = 'rip' | 'cast' | 'place' | 'roll' | 'sim' | 'match' | 'heat' | 'ease' | 'wild';
export type CoachChip = { text: string; topic: CoachTopic };
/** The few snapshot fields the coach reads (today's names; all optional in V3 fixtures). */
export type CoachView = {
  t: number;
  pending?: boolean;
  ready?: boolean;
  shadow?: number;
  capture?: string | null;
  placing?: boolean;
  reserves?: number;
  lastSlot?: number;
  changedAt?: number;
  warning?: string;
  coach?: string | null;
  /** v8 (sim/v8.ts): the Demand, the sockets and the load. */
  v8?: V8View;
  /** Something with the rider's full attention (an offer, a push or a trial). Chips stay quiet. */
  busy?: boolean;
};
export const COACH_MAX = 24;
/** Seconds a v8 lesson stands before it gives the slot back. */
const LESSON_S = 12;
export const COACH_TEXT = {
  roll: 'Tap a letter to reroll',
  cast: 'R paddle: Afterimage',
  rip: 'Ease off to rip',
  place: 'L paddle: place the soul',
  match: 'Match the sigil above',
  heat: 'Hot souls ride heavier',
  ease: 'L paddle eases the load',
  wild: 'Wild: next roll matches',
} as const satisfies Record<Exclude<CoachTopic, 'sim'>, string>;

export function createCoach() {
  let rolled = false,
    cast = false,
    ripped = false,
    placed = false;
  let wasPending = false,
    wasReady = false,
    hadCapture = false,
    lastChange = Infinity;
  // v8's lessons: two sockets on the Demand, a load ridden to its top, an ease, a wild spent.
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
  return {
    /** Call once per rendered frame with the latest snapshot. */
    next(s: CoachView): CoachChip | null {
      // Learn from transitions: a fresh socket change, a spent charge, a finished release, a placed capture.
      const changed = (s.changedAt ?? -10) > lastChange;
      // lastSlot only turns non-negative through a reroll, so it also covers a renderer mounted mid-ride.
      if ((s.lastSlot ?? -1) >= 0) rolled = true;
      if (wasReady && !s.ready && (s.shadow ?? 1) < 0.2) cast = true;
      if (wasPending && !s.pending) ripped = true;
      if (hadCapture && !s.capture && changed) placed = true;
      lastChange = s.changedAt ?? -10;
      wasPending = !!s.pending;
      wasReady = !!s.ready;
      hadCapture = !!s.capture;
      if (s.coach) return { text: s.coach.slice(0, COACH_MAX), topic: 'sim' };
      if (s.pending && !ripped) return { text: COACH_TEXT.rip, topic: 'rip' };
      const v8 = s.v8 ? lesson(s, s.v8) : null;
      if (v8) return v8;
      if (s.busy) return null;
      if (s.ready && !cast) return { text: COACH_TEXT.cast, topic: 'cast' };
      if (!s.v8 && s.capture && !s.placing && !placed) return { text: COACH_TEXT.place, topic: 'place' };
      if (!rolled && (s.reserves ?? 0) > 0 && !s.warning) return { text: COACH_TEXT.roll, topic: 'roll' };
      return null;
    },
  };
}
export type Coach = ReturnType<typeof createCoach>;
