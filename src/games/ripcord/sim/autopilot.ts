import { sockets, type Hand } from './build';
import { parentsOf, RING } from './souls';
import type { Autopilot, Offer, Rune, Soul } from './types';
import type { V8View } from './v8';

// A deterministic stand-in for the rider's hands, for sims and captures (simOpts.autopilot).
// It presses through the same tap path as touch input and draws only from its own RNG fork,
// so runs without it are untouched. It never touches load.

type PilotView = {
  t: number;
  offer: Offer | null;
  slots: readonly Rune[];
  hand: Hand;
  ready: boolean;
  canRoll: readonly boolean[];
  /** Rite recipes the build holds (clockwise from any socket), and the Rite that R would cast now. */
  recipes?: readonly (readonly Rune[])[];
  rite?: string | null;
  /** Demand, sockets, Strain, the heavy, the boss room (sim/v8.ts). */
  v8: V8View;
};

/** The sockets a recipe wants at its best-matching rotation (null: a socket the recipe leaves free). */
export function riteAim(slots: readonly Rune[], recipes: readonly (readonly Rune[])[]): (Rune | null)[] | null {
  let best: (Rune | null)[] | null = null,
    score = -1;
  for (const recipe of recipes)
    for (let r = 0; r < RING.length; r++) {
      const want: (Rune | null)[] = slots.map(() => null);
      recipe.forEach((rune, k) => (want[RING[(r + k) % RING.length]] = rune));
      const n = want.filter((w, i) => w === slots[i]).length;
      if (n > score) [best, score] = [want, n];
    }
  return best;
}

const MODES: readonly Autopilot[] = ['triples', 'random', 'sacrifice', 'rites', 'demand', 'boost', 'boost-slip'];
export const isAutopilot = (v: unknown): v is Autopilot => MODES.includes(v as Autopilot);

export function createAutopilot(mode: Autopilot, rng: () => number) {
  let nextAt = 0,
    readyAt = -1,
    draftSeen = false;
  /** The boost pilots: the one suit they invest in (the first aspect they take). */
  let suit: Soul | null = null;
  const suited = mode === 'demand' || mode === 'boost' || mode === 'boost-slip';
  const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
  /**
   * On the road cast on a heavy (boost saves it for work where hot souls run cold); in a boss arena demand casts in
   * an assault (a rush) and the boost pilots save it for the expose window (a pin, or a recipe's shatter). Keep the
   * sockets that pay (aligned to the Demand, which in an arena is the lit plate's suit, or the boosted suit), reroll
   * the rest, opposed first: in a counter that rolls toward the next plate.
   */
  function roll(v: PilotView, s: V8View, act: (tap: string) => string): string | undefined {
    const arena = s.arena && s.arena.phase !== 'done' ? s.arena : null;
    if (v.ready && arena && mode === 'demand' && arena.phase === 'assault') return act('cast');
    if (v.ready && arena && mode !== 'demand' && arena.phase === 'expose') {
      // The pin goes on a surge plate if one is ahead (hot souls run cold there), else on the next plate.
      const pending = arena.plates.map((_, i) => i).filter((i) => arena.plates[i].state === 'pending');
      if (pending.length && (arena.plates[pending[0]].surge || !pending.some((i) => arena.plates[i].surge))) return act('cast');
    }
    if (v.ready && !arena && s.holding && (mode === 'demand' || !s.strain.eligible)) return act('cast');
    // boost re-arms after Slack (a death); boost-slip re-arms at each recovery, then slips again.
    if (s.strain.slack && mode === 'boost') return act('slack');
    if (s.strain.slack && mode === 'boost-slip' && !s.strain.eligible) return act('slack');
    if (!s.demand) return;
    const mine = (i: number) => mode !== 'demand' && !!suit && parentsOf(v.slots[i]).includes(suit);
    // The War Temple demands all four in turn: there a split hand (two boosted, the rest aligned) pays best.
    // A surge plate (Strain never sits on a surge, so hot souls hit cold): every socket rolls to the plate's suit.
    let spare = arena?.plates[arena.plate]?.surge ? 0 : new Set(s.sequence).size >= 4 ? 2 : 4;
    const keep = sockets.map((_, i) => s.sockets[i].affinity === 'aligned' || (mine(i) && spare-- > 0));
    const open = sockets.map((_, i) => i).filter((i) => v.canRoll[i] && !keep[i]);
    if (!open.length) return;
    const opposed = open.filter((i) => s.sockets[i].affinity === 'opposed');
    return act(sockets[pick(opposed.length ? opposed : open)].face);
  }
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
      if (v.offer.prices) {
        // the market: the dearest card that suits him (the passive pilots keep their tithes half the time)
        if (v.offer.kind === 'forge') {
          const can = v.offer.prices.map((p) => (p <= (v.offer!.purse ?? 0) ? p : -1)),
            best = can.indexOf(Math.max(...can));
          return can[best] >= 0 ? act(sides[best]) : undefined;
        }
        const ok = v.offer.options.map((c, i) => (c.kind !== 'aspect' || (mode !== 'demand' && (!suit || c.family === suit)) ? v.offer!.prices![i] : -1));
        const i = ok.indexOf(Math.max(...ok));
        return ok[i] >= 0 ? act(sides[i]) : undefined;
      }
      if (suited) {
        // demand takes no aspects (the tray's timeout leaves them for tithes); boost takes its suit's aspect,
        // choosing the first one it is offered; other trays take the preselect.
        if (v.offer.kind !== 'aspect') return act(sides[v.offer.preselect]);
        if (mode === 'demand') return;
        const i = suit ? v.offer.options.findIndex((c) => c.family === suit) : v.offer.preselect;
        if (i < 0) return;
        suit = v.offer.options[i].family ?? null;
        return act(sides[i]);
      }
      // Random picks anything. Triples mostly trusts the preselect (the best fit for the
      // build) and sometimes chases another card. Sacrifice always takes the preselect.
      // Rites takes a Rite tome first, then a fusion tome one of its recipes needs, else the preselect.
      const ids = v.offer.options.map((c) => c.id);
      const wanted = new Set((v.recipes ?? []).flat());
      const riteCard = mode === 'rites' ? ids.findIndex((id) => id.startsWith('rite:')) : -1;
      const teach = mode === 'rites' ? v.offer.options.findIndex((c) => c.teaches && wanted.has(c.teaches)) : -1;
      const choice =
        riteCard >= 0
          ? riteCard
          : teach >= 0
            ? teach
            : mode === 'random'
          ? Math.floor(rng() * sides.length)
            : mode === 'triples' && rng() < 0.35
              ? Math.floor(rng() * sides.length)
              : v.offer.preselect;
      return act(sides[choice]);
    }
    const { lead, count } = v.hand;
    if (suited) return roll(v, v.v8, act);
    // Rites: cast the Rite the moment its recipe sits in the sockets (a plain finisher after 20 s of waiting),
    // and reroll only the sockets that miss the recipe's best rotation.
    if (mode === 'rites' && v.recipes?.length) {
      if (v.ready && (v.rite || v.t - readyAt > 20)) return act('cast');
      const want = riteAim(v.slots, v.recipes)!;
      const miss = sockets.map((_, i) => i).filter((i) => v.canRoll[i] && want[i] !== null && v.slots[i] !== want[i]);
      return miss.length ? act(sockets[pick(miss)].face) : undefined;
    }
    const burn =
      mode === 'sacrifice' ? true : mode === 'triples' || mode === 'rites' ? count >= 3 || v.t - readyAt > 8 : rng() < 0.05;
    if (v.ready && burn) return act('cast');
    const open = sockets.map((_, i) => i).filter((i) => v.canRoll[i]);
    if (!open.length) return;
    if (mode === 'random') return rng() < 0.3 ? act(sockets[pick(open)].face) : undefined;
    if (count === 4) return;
    const off = open.filter((i) => !parentsOf(v.slots[i]).includes(lead));
    if (count >= 3) return;
    return off.length ? act(sockets[pick(off)].face) : undefined;
  };
}
