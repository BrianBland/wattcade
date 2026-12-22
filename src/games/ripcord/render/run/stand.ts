// v8 heavies on the road (owner: Run): the sim marks a heavy 2 s ahead, plants it, and holds the hero until his blade
// or a Rite breaks it, or it shoulders past (sim/v8.ts). Here it gets a body: the level is cut open where he will meet
// it (level.clearing), it stands there behind a shield in the Demand's suit, he runs up and stops (choreo's `halt`),
// and every cut the sim lands is a swing on the shield. Pure and deterministic: no DOM, no canvas (standDraw.ts paints).
import type { Soul } from '../../sim/types';
import type { FelledView, HeavyView } from '../../sim/v8';
import type { Choreo, Halt } from './choreo';
import type { RunLevel } from './level';
import { topAt } from './physics';
import type { Placed } from './place';
import type { Hew } from './strikes';
import type { Solid } from './types';
import { doorNear, type Storey } from './tower';

/** What the director reads off `snapshot.v8`. */
export type StandSim = { heavy: HeavyView | null; marked: number; felled: FelledView | null; demand: Soul | null };

/** Heavy ids for the strike planner and the rigs: clear of the sim's foes (positive) and the fodder (negative). */
export const HEAVY_ID = 1_000_000;
/** His feet to its feet while he hacks at it (u): the blade meets the shield it holds out in front. */
export const STAND_GAP = 2.35;
/** The shield's plane, this far in front of the heavy's feet (u). */
export const SHIELD_AT = 1;
/** Clear deck before and behind it (u): room to land, run up and swing, and for it to stand square. */
const DECK_BEFORE = 5.2,
  DECK_AFTER = 2.6;
/** The same on a tower's floor, which is flat already. */
const FLOOR_BEFORE = 3.7,
  FLOOR_AFTER = 1;
/** It charges (u/s) when it shoulders past, and is gone this long (s) after. */
export const CHARGE_V = 8.5;
const CHARGE_S = 1.7;
/** How long before the plant it heaves the shield down (s): the slam lands as he arrives. */
const SLAM_AT = 0.42;
/** A shove of the shield every so often while it holds him (s after the plant), when no blow is landing. */
const SHOVE_EVERY = 1.9;
/** Broken, the shards stay this long (s). */
const SHATTER_S = 1.3;

export type StandPhase = 'wait' | 'hold' | 'broken' | 'past';
/** What the painter needs (`RunFrame` seam): the heavy's feet, its shield and what became of it. */
export type StandView = {
  id: number;
  x: number;
  y: number;
  suit: Soul | null;
  phase: StandPhase;
  /** Armour left on the shield as the blows that landed on screen left it (1 whole … 0). */
  armour: number;
  /** Seconds since the last blow landed on it (show clock), and since the phase began; big when never. */
  hitS: number;
  phaseS: number;
  /** Seconds to the plant while it is marked (0 once planted). */
  inS: number;
  blows: number;
};

/** From a door to where it stands (s). */
const WALK_IN = 0.9;
type Body = {
  id: number;
  door?: Placed['door'];
  /** Plant time. */
  at: number;
  x: number;
  y: number;
  halt: Halt;
  solidId: number;
  suit: Soul | null;
  phase: StandPhase;
  since: number;
  /** Show-clock times. */
  showSince: number;
  hitAt: number;
  blows: number;
  /** Render time of the last blow shown. */
  shown: number;
  armour: number;
  /** Sim side: cuts seen, the armour they left. */
  landed: number;
  left: number;
  /** The blow that broke it is on its way (the fate waits for its contact). */
  fate: FelledView | null;
  chargeX: number;
};

export type StandIn = {
  t: number;
  show: number;
  dt: number;
  frozen: boolean;
  sim: StandSim | null;
  /** The hero stands at `nominal` on the sim's clock and runs at `speed` (u/s). */
  nominal: number;
  speed: number;
  heroX: number;
  /** Where `len` u of flat ground can be cut out of sight at or after `x`, or `floor` u found on a tower's floor
   *  (run/tower.ts). */
  seat(x: number, len: number, floor: number): number;
  /** v8 towers: the floor at run x, and whether a point of the run is in the picture: there it comes in by a door. */
  storey?(x: number): Storey | null;
  seen?(x: number, y: number): boolean;
  /** Contact of the swing that breaks it (the planner's `deathAt`). */
  deathAt(id: number): number | undefined;
  /** The newest contact on it that is on screen (render time), or -Infinity. */
  contact(id: number): number;
};

/** Where a heavy is met: its deck's height and look, from the ground already there near his tier. */
export function deckAt(level: RunLevel, x0: number, x1: number, from: { y: number }, reach = 4.2): { y: number; like?: Solid } {
  let best: Solid | undefined,
    score = -Infinity;
  for (const s of level.solids(x0, x1)) {
    const x = Math.max(s.x0, Math.min(s.x1, (x0 + x1) / 2));
    const y = topAt(s, x);
    const over = Math.min(s.x1, x1) - Math.max(s.x0, x0);
    if (over < 1 || Math.abs(y - from.y) > reach) continue;
    // Broad ground near his tier; a step down is easier than a climb.
    const k = Math.min(over, x1 - x0) * 0.35 - Math.abs(y - from.y) * (y > from.y ? 0.9 : 0.6) - (s.kind === 'ledge' || s.kind === 'pillar' ? 1.2 : 0);
    if (k > score) {
      score = k;
      best = s;
    }
  }
  if (!best && reach < Infinity) return deckAt(level, x0, x1, from, Infinity); // (he comes down to it off a tower's roof)
  return best ? { y: topAt(best, Math.max(best.x0, Math.min(best.x1, (x0 + x1) / 2))), like: best } : { y: from.y };
}

export function createStand() {
  let body: Body | null = null;
  let hews: Hew[] = [];
  /** Heavies already staged or gone (a seek lands mid-hold: that one is staged where he stands). */
  let done = -1;

  function arm(p: StandIn, level: RunLevel, choreo: Choreo, cold: boolean, clear: (x0: number, x1: number) => void) {
    const sim = p.sim!;
    const planted = sim.heavy;
    const at = planted ? planted.at : sim.marked;
    const lead = Math.max(0, at - p.t);
    // Where the run will be as it plants; its deck starts out of sight (a cold start has no such courtesy).
    const len = DECK_BEFORE + DECK_AFTER;
    let x0 = cold ? p.heroX - 0.6 : p.seat(Math.min(p.nominal, p.heroX) + p.speed * lead + STAND_GAP - DECK_BEFORE, len, FLOOR_BEFORE + FLOOR_AFTER);
    let foot = choreo.footing(x0 - 0.3);
    for (let k = 0; !foot && k < 8; k++) foot = choreo.footing((x0 = p.seat(x0 + 2, len, FLOOR_BEFORE + FLOOR_AFTER)) - 0.3);
    if (!foot) return;
    const q = p.storey?.(x0);
    const x = x0 + (q ? FLOOR_BEFORE : DECK_BEFORE),
      x1 = x + (q ? FLOOR_AFTER : DECK_AFTER);
    const { y, like } = deckAt(level, x0, x1, q ?? foot);
    const [deck] = level.clearing(x0, x1, y, { like });
    clear(x0, x1);
    choreo.replan(x0 - 0.3);
    const d = q && !cold && p.seen?.(x, y) ? doorNear(q, x) : null;
    body = {
      ...(d === null ? {} : { door: { x: d, y, at: p.t } }),
      id: HEAVY_ID + Math.round(at * 100),
      at,
      x,
      y,
      halt: { x: x - STAND_GAP, x0, y },
      solidId: deck.id,
      suit: planted?.suit ?? sim.demand,
      phase: 'wait',
      since: p.t,
      showSince: p.show,
      hitAt: -Infinity,
      blows: 0,
      shown: -Infinity,
      armour: planted ? planted.hp / planted.max : 1,
      landed: planted?.landed ?? 0,
      left: planted ? planted.hp / planted.max : 1,
      fate: null,
      chargeX: x,
    };
  }
  /** Where it is drawn: on its spot, on the way there from its door, or charging off. */
  const xAt = (b: Body, t: number) => {
    if (b.phase === 'past') return b.chargeX;
    const k = b.door ? Math.min(1, (t - b.door.at) / WALK_IN) : 1;
    return b.door ? b.door.x + (b.x - b.door.x) * k * (2 - k) : b.x;
  };
  const go = (b: Body, phase: StandPhase, p: StandIn) => {
    b.phase = phase;
    b.since = p.t;
    b.showSince = p.show;
  };

  return {
    /** The heavy ahead or in his way, if any. */
    get body(): Readonly<Body> | null {
      return body;
    },
    /** He may not pass this while it stands. */
    get halt(): Halt | undefined {
      return body && (body.phase === 'wait' || body.phase === 'hold') ? body.halt : undefined;
    },
    /** Blows the planner still has to swing (this frame's). */
    get hews(): readonly Hew[] {
      return hews;
    },
    reset() {
      body = null;
      hews = [];
      done = -1;
    },
    /** One frame. Returns 'past' on the frame it starts its charge (he vaults it). */
    step(p: StandIn, level: RunLevel, choreo: Choreo, cold: boolean, clear: (x0: number, x1: number) => void): 'past' | null {
      hews = [];
      const sim = p.sim;
      let out: 'past' | null = null;
      if (sim && !body && (sim.heavy || sim.marked >= 0) && (sim.heavy?.at ?? sim.marked) !== done) arm(p, level, choreo, cold, clear);
      const b = body;
      if (!b) return null;
      const h = sim?.heavy ?? null;
      if (h && Math.abs(h.at - b.at) < 0.1) {
        if (b.phase === 'wait') {
          go(b, 'hold', p);
          b.suit = h.suit ?? b.suit;
        }
        if (h.landed > b.landed) hews.push({ at: p.t, foe: b.id, weight: 1, dead: false });
        b.landed = h.landed;
        b.left = Math.max(0.02, h.hp / h.max);
      } else if (!b.fate && b.phase !== 'broken' && b.phase !== 'past') {
        const f = sim?.felled;
        if (f && f.at >= b.at - 0.1 && f.at <= p.t + 1e-6) {
          b.fate = f;
          b.left = 0;
          if (f.by === 'cuts') hews.push({ at: f.at, foe: b.id, weight: 3, dead: true });
        } else if (!sim || p.t > b.at + 0.5) body = null; // (the mark was called off: the stage ended, a seek)
      }
      // The shield takes the damage as each blow lands on screen, not as the sim counts it.
      const last = p.contact(b.id);
      if (last > b.shown) {
        b.shown = last;
        b.blows++;
        b.hitAt = p.show;
        b.armour = b.left;
      }
      if (b.fate && b.phase !== 'broken' && b.phase !== 'past') {
        if (b.fate.by === 'past') {
          go(b, 'past', p);
          out = 'past';
        } else if (p.t >= (b.fate.by === 'rite' ? b.fate.at + 0.06 : (p.deathAt(b.id) ?? b.fate.at + 0.5))) {
          go(b, 'broken', p);
          b.hitAt = p.show;
          b.armour = 0;
        }
      }
      if (b.phase === 'past' && !p.frozen) b.chargeX -= CHARGE_V * Math.min(1, (p.t - b.since) / 0.25) * p.dt;
      if ((b.phase === 'past' && p.t - b.since > CHARGE_S) || (b.phase === 'broken' && p.show - b.showSince > SHATTER_S)) {
        done = b.at;
        body = null;
      }
      return out;
    },
    /** Its body for the rigs, the planner and the camera. */
    placed(t: number): Placed | null {
      const b = body;
      if (!b) return null;
      const base = { id: b.id, kind: 'brute' as const, x: xAt(b, t), y: b.y, solidId: b.solidId, facing: -1 as const, armor: true, ...(b.door ? { door: b.door } : {}) };
      if (b.phase === 'broken') return { ...base, reaction: 'dead', reactionS: t - b.since };
      if (b.phase === 'past') return { ...base, reaction: 'advance', reactionS: (t - b.since) * 2.4 };
      if (b.door && b.phase === 'wait' && t - b.door.at < WALK_IN) return { ...base, reaction: 'advance', reactionS: t - b.door.at };
      // The slam as it plants, then a shove now and then; braced otherwise.
      const s = t - (b.at - SLAM_AT);
      if (s >= 0 && s < 0.8) return { ...base, reaction: 'attack', reactionS: s };
      if (b.phase === 'hold') {
        const k = (t - b.at) % SHOVE_EVERY;
        if (t - b.at > SHOVE_EVERY && k < 0.8) return { ...base, reaction: 'attack', reactionS: k };
      }
      return { ...base, reaction: 'idle', reactionS: Math.max(0, t - b.since) };
    },
    view(t: number, show: number): StandView | null {
      const b = body;
      if (!b) return null;
      return {
        id: b.id,
        x: xAt(b, t),
        y: b.y,
        suit: b.suit,
        phase: b.phase,
        armour: b.armour,
        hitS: show - b.hitAt,
        phaseS: show - b.showSince,
        inS: b.phase === 'wait' ? Math.max(0, b.at - t) : 0,
        blows: b.blows,
      };
    },
  };
}
export type Stand = ReturnType<typeof createStand>;
