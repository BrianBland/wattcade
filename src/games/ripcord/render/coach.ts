// Coach chips: one short line at a time (≤ 24 characters), triggered by what the rider has or hasn't
// done yet, never by the clock. Each lesson retires for the rest of the ride once it is learned.
// A sim-provided `coach` string (SnapshotV3Extra) wins when present.

export type CoachTopic = 'rip' | 'cast' | 'place' | 'roll' | 'sim';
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
  /** Something with the rider's full attention (an offer, a push or a trial). Chips stay quiet. */
  busy?: boolean;
};
export const COACH_MAX = 24;
export const COACH_TEXT = {
  roll: 'Tap a letter to reroll',
  cast: 'R paddle: Afterimage',
  rip: 'Ease off to rip',
  place: 'L paddle: place the soul',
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
      if (s.busy) return null;
      if (s.ready && !cast) return { text: COACH_TEXT.cast, topic: 'cast' };
      if (s.capture && !s.placing && !placed) return { text: COACH_TEXT.place, topic: 'place' };
      if (!rolled && (s.reserves ?? 0) > 0 && !s.warning) return { text: COACH_TEXT.roll, topic: 'roll' };
      return null;
    },
  };
}
export type Coach = ReturnType<typeof createCoach>;
