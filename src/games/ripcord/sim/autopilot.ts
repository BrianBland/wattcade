import type { Hand } from './build';
import { sockets } from './build';
import { OPPOSITE, parentsOf } from './souls';
import type { Trial } from './trial';
import type { Autopilot, Offer, Rune, Soul } from './types';

// A deterministic stand-in for the rider's hands, for sims and captures (simOpts.autopilot).
// It presses through the same tap path as touch input and draws only from its own RNG fork,
// so runs without it are untouched. It never touches load.

export type PilotView = {
  t: number;
  offer: Offer | null;
  slots: readonly Rune[];
  hand: Hand;
  ready: boolean;
  capture?: Soul;
  placing: boolean;
  canSwitch: boolean;
  canRoll: readonly boolean[];
};

export const isAutopilot = (v: unknown): v is Autopilot => v === 'triples' || v === 'random' || v === 'sacrifice';

export function createAutopilot(mode: Autopilot, rng: () => number) {
  let nextAt = 0,
    readyAt = -1,
    draftSeen = false;
  const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
  return function decide(v: PilotView): string | undefined {
    if (!v.ready) readyAt = -1;
    else if (readyAt < 0) readyAt = v.t;
    if (!v.offer) draftSeen = false;
    if (v.t < nextAt) return;
    const act = (tap: string) => {
      nextAt = v.t + 0.5 + rng() * 0.6;
      return tap;
    };
    if (v.offer) {
      if (!draftSeen) {
        draftSeen = true;
        nextAt = v.t + 1.5; // read the cards first
        return;
      }
      const sides = v.offer.options.length === 3 ? ['left', 'up', 'right'] : ['left', 'right'];
      // Random picks anything. Triples mostly trusts the preselect (the best fit for the
      // build) and sometimes chases another card. Sacrifice always takes the preselect.
      const choice =
        mode === 'random'
          ? Math.floor(rng() * sides.length)
          : mode === 'triples' && rng() < 0.35
            ? Math.floor(rng() * sides.length)
            : v.offer.preselect;
      return act(sides[choice]);
    }
    const { lead, count } = v.hand;
    const burn =
      mode === 'sacrifice' ? true : mode === 'triples' ? count >= 3 || v.t - readyAt > 8 : rng() < 0.05;
    if (v.ready && burn) return act('cast');
    // A waiting capture: arm it, then drop it where it grows the lead (or breaks the lead's
    // only rival when it is the lead itself).
    if (v.capture && v.canSwitch && mode !== 'random') {
      if (!v.placing) return act('store');
      const spots = sockets.map((_, i) => i).filter((i) => v.canRoll[i] && v.slots[i] !== lead);
      const any = sockets.map((_, i) => i).filter((i) => v.canRoll[i]);
      const at = spots.length ? pick(spots) : any.length ? pick(any) : -1;
      return act(at < 0 ? 'store' : sockets[at].face);
    }
    if (v.placing) return act('store'); // random mode never keeps a placement armed
    const open = sockets.map((_, i) => i).filter((i) => v.canRoll[i]);
    if (!open.length) return;
    if (mode === 'random') return rng() < 0.3 ? act(sockets[pick(open)].face) : undefined;
    if (count === 4) return;
    // v4: a landing opposite burns a held soul. Reroll the lead's opposite first (the discard never comes
    // back, so the lead is safe); with a triple and only risky sockets left, hold.
    const off = open.filter((i) => !parentsOf(v.slots[i]).includes(lead));
    const safe = off.filter((i) => v.slots[i] === OPPOSITE[lead]);
    if (safe.length) return act(sockets[pick(safe)].face);
    if (count >= 3) return;
    return off.length ? act(sockets[pick(off)].face) : undefined;
  };
}

/** While a trial is live, the autopilot's rider rides its band (the follow-cue script reads hooks). */
export function trialHooks(
  hooks: { powerFtp: number; cadence: number },
  trial: Trial | null,
  sec: number,
  ftp: number,
) {
  if (!trial || trial.won || sec < trial.start - 2 || sec >= trial.end) return hooks;
  const cadence = trial.high ? (trial.low + trial.high) / 2 : Math.max(hooks.cadence, trial.low + 3);
  return { powerFtp: Math.max(hooks.powerFtp, trial.watts / ftp + 0.01), cadence };
}
