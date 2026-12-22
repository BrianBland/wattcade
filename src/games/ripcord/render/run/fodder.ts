// Fodder and breakables (owner: Run): presentation-only bodies that make contact the rhythm of the run. The sim's
// foes come in waves; between them the blade would swing at nothing for seconds. This keeps a body on the blade about
// every CONTACT_EVERY seconds (denser in recovery, thinner when sim foes are near): breakable props standing on
// platform tops (sparse fixed dressing per room, plus one set on the hero's planned route just past the edge of the
// view) and fodder that scurries or swoops at him (rats and crows outdoors, imps, dolls and novices in the cathedral,
// beetles in the ossuary and on the ferry). They are FoePlaces with NEGATIVE ids and `fodder`/`prop` set: no sim
// enemy, no score, no trainer effect; looks are a function of the level seed and world x.
//
// Each frame the director steps this before Impact's planStrikes and publishes `fodderContacts()`: the upcoming
// moments the blade reaches one. Impact may turn a contact into a light strike (strikeOf/deathAt for its id); the
// body is then delivered to the blade like a sim victim. A contact Impact leaves alone is trampled: the hero kicks or
// shoulders through it when his body reaches it. A sim swing's blade also breaks anything it sweeps (collateral).
// Fodder that has not committed scatters when sim foes arrive. Pure: no DOM, no clock but the frame's.
import type { Kind } from '../../sim/types';
import { CHUNK, grammarOf, type Grammar, type RunLevel } from './level';
import { inside, topAt } from './physics';
import type { FodderKind, FoePlace, FoeReaction, PropKind, Solid, Strike } from './types';
import { doorNear, type Storey } from './tower';
import { bladeReach, HERO_DRAW, REACH } from './tune';

/** One upcoming moment the blade reaches a fodder body or a breakable (render seconds; feet in world units). */
export type FodderContact = {
  id: number;
  at: number;
  x: number;
  y: number;
  prop: boolean;
};
/** A presentation-only placement (negative id, `fodder` or `prop` set). */
export type FodderPlace = FoePlace & ({ fodder: FodderKind } | { prop: PropKind });

/** Seconds between blade contacts the run aims for in work, and in recovery (easy pacing). Tunables live here: the
 *  renderer has no tuning access. */
export const CONTACT_EVERY = 1.5;
export const CONTACT_EASY = 1.2;
/** Seconds of the hero's plan this looks ahead (contacts are published this far out). */
export const FODDER_HORIZON = 1.4;
/** No fodder contact closer than this to a sim swing's contact (seconds): fodder never crowds a real kill. */
export const SIM_CLEAR = 0.45;
/** A fodder body must enter from off screen: the soonest contact it can be scheduled for (s). */
const LEAD = 0.55;
/** Fastest a ground fodder scurries (u/s) and the slowest it is worth sending. */
const SCURRY_MAX = 9,
  SCURRY_MIN = 2.5;
/** Swoop flight time range (s). */
const SWOOP_S = 0.55;
/** A sim foe this close ahead (u) is about to be fought: uncommitted fodder scatters. */
const SCATTER_U = 4;
/** Dead bodies stay listed this long (their gore plays from the death). */
const DEAD_KEEP = 1.2;
/** Seconds a body waits past its contact for the hero before it gives up and leaves. */
const GIVE_UP = 0.7;
/** Static dressing: spacing range between props on one top (u), the widest a top must be to carry one, and the chance
 *  a spot gets one (each prop shatters into 4-14 pieces, so the floor stays readable after a pack). */
const DRESS_GAP: [number, number] = [9, 14];
const DRESS_MIN_W = 2.4;
const DRESS_P = 0.55;
/** First id of the fixed props (rooms × 64 + k); dynamic bodies count down from -1. */
const PROP_BASE = 1_000_000;

const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0, c = 0) => fr(Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const pick = <T>(list: readonly T[], r: number): T => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/** Who lives where: ground fodder, flyers, and the breakables a district stands about. */
export const CAST: Record<
  Grammar,
  {
    ground: readonly FodderKind[];
    air: readonly FodderKind[];
    props: readonly PropKind[];
  }
> = {
  yard: { ground: ['rat'], air: ['crow'], props: ['crate', 'lantern', 'urn'] },
  roofs: {
    ground: ['rat'],
    air: ['crow'],
    props: ['gargoyle', 'lantern', 'crate'],
  },
  train: { ground: ['rat'], air: ['crow'], props: ['crate', 'lantern'] },
  market: {
    ground: ['rat', 'novice'],
    air: ['crow'],
    props: ['crate', 'urn', 'lantern'],
  },
  foundry: {
    ground: ['beetle', 'imp'],
    air: ['imp'],
    props: ['crate', 'lantern', 'urn'],
  },
  cathedral: {
    ground: ['novice', 'doll', 'imp'],
    air: ['imp'],
    props: ['candelabra', 'pew', 'reliquary', 'urn'],
  },
  ferry: {
    ground: ['beetle', 'rat'],
    air: ['crow'],
    props: ['lantern', 'skulls', 'urn'],
  },
  ossuary: {
    ground: ['beetle', 'rat'],
    air: ['crow'],
    props: ['skulls', 'reliquary', 'candelabra'],
  },
  viaduct: {
    ground: ['rat', 'novice'],
    air: ['crow'],
    props: ['gargoyle', 'lantern', 'crate'],
  },
  arena: {
    ground: ['novice', 'imp'],
    air: ['imp'],
    props: ['candelabra', 'pew', 'urn'],
  },
};
/** A fallback sim look for drawers that ignore `fodder`/`prop`. */
const LOOK: Record<FodderKind, Kind> = {
  rat: 'hound',
  beetle: 'hound',
  crow: 'wraith',
  imp: 'monk',
  doll: 'monk',
  novice: 'monk',
};
/** Half widths (u) for contact tests. */
const BIG_PROPS = new Set<PropKind>(['pew', 'gargoyle']);
const halfOf = (b: { prop?: PropKind }) => (b.prop ? (BIG_PROPS.has(b.prop) ? 0.6 : 0.3) : 0.25);

/** One sample of the hero's planned feet (render seconds). */
export type PathPt = { t: number; x: number; y: number; grounded: boolean };
export type FodderInput = {
  t: number;
  /** Seconds since the last frame (0 while frozen). */
  dt: number;
  frozen: boolean;
  /** The hero now and his planned feet from now to ~FODDER_HORIZON ahead (render clock), oldest first. */
  hero: { x: number; y: number; vx: number; grounded: boolean };
  path: readonly PathPt[];
  /** The rider is moving (the hero idles otherwise: nothing is sent at him). */
  moving: boolean;
  /** 0 = recovery, 1 = hardest work. */
  intensity: number;
  /** Live sim foes where they stand (for thinning and scattering). */
  simFoes: readonly { x: number; y: number }[];
  /** The hero's planned sim swings (render times; their blade sweeps fodder and props as collateral). */
  swings: readonly Strike[];
  /** View edges in world units: fodder enters from beyond them, route props stand past the right one. */
  viewLeft: number;
  viewRight: number;
  viewTop: number;
  /** v8 towers: the floor at run x (null on the road). Whatever scurries at him there comes out of its doors. */
  storey?(x: number): Storey | null;
  /** The towers in or near the picture (run x): dressed whole before they scroll in, and kept until they are gone. */
  hall?: readonly [number, number] | null;
  /** Impact's strike on a fodder id (and its death time), from the last planStrikes. */
  strikeOf(id: number): Strike | undefined;
  deathAt(id: number): number | undefined;
  /** No new fodder (boss on stage, a finisher playing). */
  hold?: boolean;
};

type Mode = 'prop' | 'scurry' | 'swoop';
type Body = {
  id: number;
  mode: Mode;
  fodder?: FodderKind;
  prop?: PropKind;
  x: number;
  y: number;
  /** Where it set out (dynamic fodder) and when. */
  x0: number;
  y0: number;
  t0: number;
  /** The tier a scurrier keeps. */
  lane: number;
  solidId: number;
  /** Planned contact (render s); NaN for fixed dressing until the route meets it. */
  at: number;
  /** Blade point it is heading for. */
  bx: number;
  by: number;
  reaction: FoeReaction;
  since: number;
  vx: number;
  vy: number;
  dead?: number;
  flee?: number;
  door?: FoePlace['door'];
  /** Fixed dressing (deterministic per room). */
  fixed?: boolean;
};

export interface Fodder {
  /** Advance to this frame; returns every body to draw (alive and recently dead). */
  step(p: FodderInput, level: RunLevel): FodderPlace[];
  /** Upcoming blade contacts (render seconds), soonest first. */
  contacts(): readonly FodderContact[];
  /** A body is at the blade when a strike on it connects: a flyer always is (it comes to the blade), a scurrier only
   *  if the hero is still on its tier, a prop only if the hero's feet at contact put it in reach. Used by the
   *  director's swing judge. */
  deliverable(id: number, st: Pick<Strike, 'reach'>, heroAt: { x: number; y: number }): boolean;
  /** Where a fodder body stands now (for the judge and tests). */
  body(id: number): FodderPlace | undefined;
  /** Render times of contacts made so far (deaths), for tests and metrics. */
  readonly made: readonly number[];
  /** Counters for tuning: bodies scheduled per mode, and how the dynamic ones ended. */
  readonly stats: {
    prop: number;
    scurry: number;
    swoop: number;
    dead: number;
    gaveUp: number;
    fled: number;
    passed: number;
  };
  /** Take the bodies out of a fight's ground, before it scrolls in (v8 heavies and arenas). */
  clear(x0: number, x1: number): void;
  reset(): void;
}

let published: readonly FodderContact[] = [];
/** The upcoming fodder/breakable contacts from the director's last frame (Impact's planStrikes reads these). */
export function fodderContacts(): readonly FodderContact[] {
  return published;
}

/** The fixed breakables of one room: sparse, on wide open tops, never on spikes or in a doorway. Pure. */
export function propsOf(level: RunLevel, i: number, seed: number): Body[] {
  const [chunk] = level.span(i * CHUNK + 0.5, i * CHUNK + 0.5);
  const cast = CAST[chunk.district as Grammar] ?? CAST.yard;
  const out: Body[] = [];
  const bad = chunk.features.filter((f) => f.kind === 'spikes' || f.kind === 'door' || f.kind === 'gap');
  const fight = (x: number) => !!chunk.clear?.some(([a, b]) => x > a - 0.5 && x < b + 0.5);
  let k = 0;
  for (const s of chunk.solids) {
    if (s.x1 - s.x0 < DRESS_MIN_W || s.kind === 'pillar') continue;
    let x = s.x0 + 0.8 + (DRESS_GAP[1] - DRESS_GAP[0]) * hash(seed, s.id, 1) * 0.6;
    while (x < s.x1 - 0.8 && k < 64) {
      const ok = !bad.some((f) => x > f.x - 0.8 && x < f.x + f.w + 0.8) && !fight(x) && openTop(level, s, x);
      if (ok && hash(seed, s.id, x) < DRESS_P) {
        const prop = pick(cast.props, hash(seed, Math.round(x * 4), 7));
        out.push(propBody(-(PROP_BASE + i * 64 + k++), prop, x, topAt(s, x), s.id, true));
      }
      x += DRESS_GAP[0] + (DRESS_GAP[1] - DRESS_GAP[0]) * hash(seed, s.id, x + 3);
    }
  }
  return out;
}

/** True when the top of s at x is open: nothing stands on it within a prop's width and a body's height. */
function openTop(level: RunLevel, s: Solid, x: number) {
  if (x < s.x0 + 0.5 || x > s.x1 - 0.5) return false;
  const near = level.solids(x - 1.5, x + 1.5);
  for (const dx of [-0.3, 0, 0.3]) if (inside(near, x + dx, topAt(s, x + dx) + 0.02, 1.1, 0.04)) return false;
  return true;
}

function propBody(id: number, prop: PropKind, x: number, y: number, solidId: number, fixed: boolean): Body {
  return {
    id,
    mode: 'prop',
    prop,
    x,
    y,
    x0: x,
    y0: y,
    t0: -Infinity,
    lane: y,
    solidId,
    at: NaN,
    bx: x,
    by: y,
    reaction: 'idle',
    since: 0,
    vx: 0,
    vy: 0,
    fixed,
  };
}

/** Hero feet on the plan at render time `at` (interpolated between samples). */
export function pathAt(path: readonly PathPt[], at: number): PathPt | null {
  if (!path.length) return null;
  if (at <= path[0].t) return path[0];
  for (let k = 1; k < path.length; k++) {
    const b = path[k];
    if (at > b.t) continue;
    const a = path[k - 1],
      q = (at - a.t) / Math.max(1e-6, b.t - a.t);
    return {
      t: at,
      x: a.x + (b.x - a.x) * q,
      y: a.y + (b.y - a.y) * q,
      grounded: q < 0.5 ? a.grounded : b.grounded,
    };
  }
  return null;
}

/** The top at exactly x nearest `near` (no sideways search), or null over a gap. */
function topNear(level: RunLevel, x: number, near: number): { y: number; s: Solid } | null {
  let best: { y: number; s: Solid } | null = null;
  for (const s of level.solids(x - 0.1, x + 0.1)) {
    if (x < s.x0 || x > s.x1) continue;
    const y = topAt(s, x);
    if (!best || Math.abs(y - near) < Math.abs(best.y - near)) best = { y, s };
  }
  return best;
}

export function createFodder(seed: number): Fodder {
  const bodies = new Map<number, Body>();
  const rooms = new Map<number, Body[]>();
  let serial = 0;
  let made: number[] = [];
  let lastT = -Infinity;
  /** Render times of every contact so far (sim swings that connected, fodder deaths): the rhythm's memory. */
  let beats: number[] = [];
  let contacts: FodderContact[] = [];
  const stats = {
    prop: 0,
    scurry: 0,
    swoop: 0,
    dead: 0,
    gaveUp: 0,
    fled: 0,
    passed: 0,
  };

  function kill(b: Body, at: number, vx: number, vy: number) {
    if (b.dead !== undefined) return;
    b.dead = at;
    b.reaction = 'dead';
    b.since = at;
    b.vx = vx;
    b.vy = vy;
    made.push(at);
    beats.push(at);
    if (!b.fixed) stats.dead++;
  }

  /** Schedule one contact at render time T on the hero's plan: a route prop when its spot is still off screen, else a
   *  fodder pack that comes at him. Returns false when nothing fits. */
  function schedule(p: FodderInput, level: RunLevel, T: number): boolean {
    const h = pathAt(p.path, T);
    if (!h) return false;
    const g = grammarOf(level.stageAt(h.x));
    const cast = CAST[g];
    const r = hash(seed, Math.round(h.x * 3), 11);
    const reach = REACH * 0.9;
    if (h.grounded) {
      // A breakable on the route, beyond the right edge of the view so it never pops in.
      const px = h.x + reach;
      const top = topNear(level, px, h.y);
      const on = p.storey?.(h.x) ?? null;
      if (r < 0.45 && !on && !p.storey?.(px) && top && Math.abs(top.y - h.y) < 0.12 && px > p.viewRight + 0.8 && openTop(level, top.s, px)) {
        let clash = false;
        for (const b of bodies.values())
          if (b.mode === 'prop' && b.dead === undefined && Math.abs(b.x - px) < 1.6 && Math.abs(b.y - top.y) < 0.5) clash = true;
        if (!clash) {
          const prop = pick(cast.props, hash(seed, Math.round(px * 4), 7));
          const b = propBody(-1 - serial++, prop, px, top.y, top.s.id, false);
          b.at = T;
          bodies.set(b.id, b);
          stats.prop++;
          return true;
        }
      }
      // Ground fodder scurrying along his tier from beyond the right edge (the tier must carry it all the way).
      const bx = h.x + reach;
      const door = on ? doorNear(on, bx + 1.2, bx + 0.5) : null;
      const x0 = on ? (door ?? NaN) : Math.max(p.viewRight + 0.7, bx + 1.2);
      if (!(x0 >= bx + 0.4)) return false;
      let open = true;
      for (let x = bx; x <= x0 && open; x += 0.45) {
        const q = topNear(level, x, h.y);
        if (!q || Math.abs(q.y - h.y) > 0.32) open = false;
      }
      const v = (x0 - bx) / Math.max(1e-3, T - p.t);
      if (open && v <= SCURRY_MAX) {
        const kind = pick(cast.ground, hash(seed, Math.round(bx * 2), 5));
        // A pack of one to three: the lead takes the blade, the rest are trampled or swept.
        const n = r < 0.3 ? 3 : r < 0.65 ? 2 : 1;
        stats.scurry += n;
        for (let j = 0; j < n; j++) {
          const lag = j * (0.16 + 0.05 * hash(seed, bx, j));
          const id = -1 - serial++;
          // (out of a door they come one after another)
          const xs = on ? x0 : x0 + Math.max(v, SCURRY_MIN) * lag;
          const q = topNear(level, xs, h.y);
          bodies.set(id, {
            id,
            mode: 'scurry',
            fodder: kind,
            x: xs,
            y: q?.y ?? h.y,
            x0: xs,
            y0: q?.y ?? h.y,
            t0: on ? p.t + lag : p.t,
            ...(on ? { door: { x: x0, y: h.y, at: p.t + lag } } : {}),
            lane: h.y,
            solidId: q?.s.id ?? -1,
            at: T + lag,
            bx,
            by: h.y,
            reaction: 'advance',
            since: p.t,
            vx: -v,
            vy: 0,
          });
        }
        return true;
      }
    }
    if (p.storey?.(h.x)) return false; // (no way in for a flyer)
    // A flyer swooping down from the upper right to meet the blade (in the air, or over broken ground).
    const kind = pick(cast.air, hash(seed, Math.round(h.x * 2), 13));
    const id = -1 - serial++;
    const bx = h.x + reach,
      by = h.y + (h.grounded ? 0.35 : 0.5);
    const x0 = Math.max(p.viewRight + 1, bx + 3),
      y0 = Math.max(by + 2.4, Math.min(p.viewTop + 0.6, by + 4.5));
    stats.swoop++;
    bodies.set(id, {
      id,
      mode: 'swoop',
      fodder: kind,
      x: x0,
      y: y0,
      x0,
      y0,
      t0: Math.max(p.t, T - SWOOP_S - 0.3),
      lane: by,
      solidId: -1,
      at: T,
      bx,
      by,
      reaction: 'advance',
      since: p.t,
      vx: 0,
      vy: 0,
    });
    return true;
  }

  return {
    clear(x0, x1) {
      for (const b of bodies.values()) if (b.dead === undefined && b.x > x0 - 0.5 && b.x < x1 + 0.5) bodies.delete(b.id);
    },
    step(p, level) {
      const t = p.t;
      if (t < lastT - 0.05) this.reset();
      lastT = t;
      // Fixed dressing for the rooms around the view.
      const [from, to] = p.hall ?? [Infinity, -Infinity];
      const i0 = Math.floor(Math.min(p.viewLeft - 2, from) / CHUNK),
        i1 = Math.floor(Math.max(p.viewRight + 16, to) / CHUNK);
      for (let i = i0; i <= i1; i++) {
        if (rooms.has(i)) continue;
        const list = propsOf(level, i, seed);
        rooms.set(i, list);
        for (const b of list) bodies.set(b.id, b);
      }
      for (const [i, list] of rooms)
        if (i < i0 - 1 || i > i1 + 2) {
          for (const b of list) bodies.delete(b.id);
          rooms.delete(i);
        }
      const hero = p.hero;
      // Sim swings that connect are beats too (the rhythm counts every contact).
      for (const st of p.swings)
        if (st.contactAt <= t && st.contactAt > t - 0.5 && !beats.some((b) => Math.abs(b - st.contactAt) < 0.02)) beats.push(st.contactAt);
      beats = beats.filter((b) => b > t - 6).sort((a, b) => a - b);
      made = made.filter((m) => m > t - 30);
      // Sim contacts to keep clear of: planned swings, and every sim foe ahead at the moment the hero would reach it.
      const simAt: number[] = [];
      for (const st of p.swings) if (st.contactAt > t) simAt.push(st.contactAt);
      const speed = Math.max(3, hero.vx);
      for (const f of p.simFoes) if (f.x > hero.x + 0.5 && f.x < hero.x + 30) simAt.push(t + (f.x - hero.x - REACH) / speed);
      // Scatter: a sim foe about to be fought, or a sim contact on top of this one, sends uncommitted fodder off.
      const simNear = p.simFoes.some((f) => f.x > hero.x - 1 && f.x < hero.x + SCATTER_U);
      // ---- move and resolve ----
      for (const b of bodies.values()) {
        if (b.dead !== undefined) {
          if (t - b.dead > DEAD_KEEP || t < b.dead - 0.5) bodies.delete(b.id);
          continue;
        }
        const st = p.strikeOf(b.id);
        const death = st ? (p.deathAt(b.id) ?? st.contactAt) : undefined;
        // Collateral: a sim swing's blade sweeps whatever stands in it.
        for (const sw of p.swings) {
          if (t < sw.contactAt || sw.contactAt < t - 0.1 || sw.victims.includes(b.id)) continue;
          const hc = pathAt(p.path, sw.contactAt) ?? { x: hero.x, y: hero.y };
          const tip = hc.x + bladeReach(sw);
          if (b.x > hc.x - 0.2 && b.x < tip + 0.5 + halfOf(b) && Math.abs(b.y - hc.y) < 1.1) {
            const d = sw.dir ?? 0;
            kill(b, sw.contactAt, Math.cos(d) * 6 + 2, Math.sin(d) * 6 + 3);
          }
        }
        if (b.dead !== undefined) continue;
        if (death !== undefined && t >= death) {
          const d = st?.dir ?? 0;
          kill(b, death, Math.cos(d) * 7 + 1.5, Math.sin(d) * 7 + 2.5);
          continue;
        }
        // Trampled: the hero's body reaches it (kicked or shouldered through) with no strike due on it.
        const dy = b.y - hero.y;
        if (death === undefined && Math.abs(b.x - hero.x) < 0.22 + halfOf(b) && dy > -0.5 && dy < 0.95) {
          kill(b, t, Math.max(4, hero.vx * 0.8) + 2, b.prop ? 3 : 4.5);
          continue;
        }
        if (b.mode === 'prop') {
          if (b.x < Math.min(hero.x - 14, from)) {
            if (!b.fixed) stats.passed++;
            bodies.delete(b.id);
          }
          continue;
        }
        if (p.frozen) continue;
        const committed = !!st || b.at - t < 0.4;
        if (b.flee === undefined && !committed && (simNear || simAt.some((q) => Math.abs(q - b.at) < SIM_CLEAR))) {
          b.flee = t;
          b.reaction = 'advance';
          b.since = t;
        }
        if (b.flee !== undefined || t > b.at + GIVE_UP) {
          // Off it goes: rats turn tail, flyers climb away.
          const k = t - (b.flee ?? b.at + GIVE_UP);
          if (b.mode === 'scurry') {
            b.vx = SCURRY_MAX;
            b.x += b.vx * p.dt;
            const q = topNear(level, b.x, b.lane);
            if (q && Math.abs(q.y - b.y) < 0.4) b.y = q.y;
            else if (b.door) bodies.delete(b.id); // (off its floor: back in the walls)
          } else {
            b.vx = 5;
            b.vy = 6;
            b.x += b.vx * p.dt;
            b.y += b.vy * p.dt;
          }
          if (k > 1.6 || b.x > p.viewRight + 3 || b.y > p.viewTop + 3) {
            if (b.flee !== undefined) stats.fled++;
            else stats.gaveUp++;
            bodies.delete(b.id);
          }
          continue;
        }
        // Heading for the blade: the end follows where the plan puts the blade at its contact.
        const at = st ? st.contactAt : b.at;
        const hc = pathAt(p.path, at);
        if (hc && at > t) {
          const reach = st ? bladeReach(st, REACH / HERO_DRAW) * 0.78 : REACH * 0.9;
          b.bx = hc.x + reach;
          b.by = b.mode === 'swoop' ? hc.y + (hc.grounded ? 0.35 : 0.5) : b.lane;
        }
        const px = b.x,
          py = b.y;
        const span = Math.max(1e-3, at - b.t0);
        const s = clamp((t - b.t0) / span, 0, 1);
        if (b.mode === 'scurry') {
          if (t < at) b.x = b.x0 + (b.bx - b.x0) * s;
          else b.x -= Math.max(2, Math.abs(b.x0 - b.bx) / span) * p.dt; // past its mark: keeps scurrying into him
          const q = topNear(level, b.x, b.lane);
          b.y = q && Math.abs(q.y - b.lane) < 0.4 ? q.y : b.y;
          if (q) b.solidId = q.s.id;
          if (b.fodder === 'imp' || b.fodder === 'novice')
            b.y += Math.abs(Math.sin((t - b.t0) * (b.fodder === 'imp' ? 13 : 17) + b.id)) * (b.fodder === 'imp' ? 0.32 : 0.08);
        } else {
          // Quadratic swoop: dive from the upper right, flatten into the blade.
          const cx = b.bx + 1.6,
            cy = b.by - 0.3;
          const e = 1 - (1 - s) * (1 - s);
          if (t >= b.t0) {
            b.x = (1 - e) * (1 - e) * b.x0 + 2 * (1 - e) * e * cx + e * e * b.bx;
            b.y = (1 - e) * (1 - e) * b.y0 + 2 * (1 - e) * e * cy + e * e * b.by;
          }
          if (t >= at) {
            b.x -= 4 * (t - at);
            b.y += 1.5 * (t - at);
          }
        }
        if (p.dt > 0) {
          b.vx = (b.x - px) / p.dt;
          b.vy = (b.y - py) / p.dt;
        }
        const near = b.x - hero.x < 1.6;
        const r: FoeReaction = near ? 'attack' : 'advance';
        if (r !== b.reaction) {
          b.reaction = r;
          b.since = t;
        }
      }
      // ---- the rhythm: fill any gap longer than the interval with a new contact ----
      const interval = CONTACT_EASY + (CONTACT_EVERY - CONTACT_EASY) * clamp(p.intensity / 0.5, 0, 1);
      // A sim foe on the way counts as a contact when he will reach it (so fodder thins ahead of a real fight).
      const upcoming: number[] = [...simAt];
      // Route contacts already set: fodder and props the plan reaches (fixed dressing included).
      const route = (b: Body): number => {
        if (b.dead !== undefined || b.flee !== undefined) return NaN;
        if (b.mode !== 'prop') return b.at;
        for (let k = 1; k < p.path.length; k++) {
          const a = p.path[k - 1],
            c = p.path[k];
          const reach = REACH * 0.9;
          if (a.x + reach < b.x - halfOf(b) && c.x + reach >= b.x - halfOf(b) && Math.abs(c.y - b.y) < 0.4 && c.grounded) return c.t;
          if (c.x > b.x + 1) break;
        }
        return NaN;
      };
      const due: Array<{ b: Body; at: number }> = [];
      for (const b of bodies.values()) {
        const at = route(b);
        if (Number.isFinite(at) && at > t) {
          due.push({ b, at });
          upcoming.push(at);
        }
      }
      upcoming.sort((a, b) => a - b);
      const ok = p.moving && !p.hold && !simNear && hero.vx > 1 && p.path.length > 1;
      if (ok) {
        let a = beats.length ? beats[beats.length - 1] : t - interval * 0.5;
        const horizon = p.path[p.path.length - 1].t;
        for (const c of [...upcoming, Infinity]) {
          if (c - a > interval + 0.2) {
            let T = Math.max(a + interval, t + LEAD);
            if (T > horizon || T > t + FODDER_HORIZON) break;
            if (c - T < SIM_CLEAR) T = c - SIM_CLEAR;
            if (T >= t + LEAD && T - a >= SIM_CLEAR && !simAt.some((s) => Math.abs(s - T) < SIM_CLEAR) && schedule(p, level, T)) break;
          }
          a = Math.max(a, c);
          if (a > t + FODDER_HORIZON) break;
        }
      }
      // ---- publish ----
      contacts = [];
      for (const { b, at } of due) {
        if (at > t + FODDER_HORIZON || simAt.some((s) => Math.abs(s - at) < 0.3)) continue;
        contacts.push({
          id: b.id,
          at,
          x: b.mode === 'prop' ? b.x : b.bx,
          y: b.mode === 'prop' ? b.y : b.by,
          prop: b.mode === 'prop',
        });
      }
      contacts.sort((a, b) => a.at - b.at);
      published = contacts;
      const out: FodderPlace[] = [];
      for (const b of bodies.values()) {
        if (b.mode !== 'prop' && t < b.t0) continue;
        if (b.x < Math.min(p.viewLeft - 4, from) || b.x > Math.max(p.viewRight + 6, to)) continue;
        const base = {
          id: b.id,
          x: b.x,
          y: b.y,
          solidId: b.solidId,
          facing: (b.mode !== 'prop' && (b.flee !== undefined || b.x < hero.x) ? 1 : -1) as -1 | 1,
          reaction: b.reaction,
          reactionS: Math.max(0, t - b.since),
          ...(b.mode !== 'prop' || b.dead !== undefined ? { vx: b.vx, vy: b.vy } : {}),
          ...(b.door ? { door: b.door } : {}),
        };
        if (b.prop) out.push({ ...base, kind: 'masonry', prop: b.prop });
        else if (b.fodder) out.push({ ...base, kind: LOOK[b.fodder], fodder: b.fodder });
      }
      return out;
    },
    contacts: () => contacts,
    deliverable(id, st, hc) {
      const b = bodies.get(id);
      if (!b || b.dead !== undefined || b.flee !== undefined) return false;
      // A flyer follows the blade wherever it goes; a scurrier keeps its tier, so the hero must still be on it.
      if (b.mode === 'swoop') return true;
      if (b.mode === 'scurry') return Math.abs(b.lane - hc.y) < 1.0;
      const dx = b.x - hc.x;
      return dx > -0.4 - halfOf(b) && dx < bladeReach(st, REACH / HERO_DRAW) + 0.45 + halfOf(b) && Math.abs(b.y - hc.y) < 1.0;
    },
    body(id) {
      const b = bodies.get(id);
      if (!b) return undefined;
      return {
        id: b.id,
        kind: b.prop ? 'masonry' : LOOK[b.fodder!],
        x: b.x,
        y: b.y,
        solidId: b.solidId,
        facing: -1,
        reaction: b.reaction,
        reactionS: 0,
        ...(b.prop ? { prop: b.prop } : { fodder: b.fodder! }),
      } as FodderPlace;
    },
    get made() {
      return made;
    },
    stats,
    reset() {
      bodies.clear();
      rooms.clear();
      made = [];
      beats = [];
      contacts = [];
      published = [];
      lastT = -Infinity;
    },
  };
}
