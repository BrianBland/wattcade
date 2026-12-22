// Foe placement (owner: Run): puts the sim's enemies into the platform world. A foe's x comes from the sim (screen
// fraction → world units, with the hero's drift locked in when it appears and eased after, so nobody slides); its y is
// a surface at that x. Foes walk toward the hero, keep a tier, crouch and hop between tiers, and fall at gaps; wraiths
// float. Every victim is delivered to the blade: from the moment its swing is planned it lunges along its tier or
// leaps (wind-up, then an arc) to where the blade connects, so at `contactAt` it is in reach whatever the hero is
// doing. Survivors are knocked back and fall to a tier; foes the sim already killed stay until their swing lands.
// Pure: no DOM, no clock but the frame's.
import type { Kind } from '../../sim/types';
import type { RunLevel } from './level';
import { inside, topAt } from './physics';
import { doorNear, type Storey } from './tower';
import { heroFace, type FoePlace, type FoeReaction, type HeroPose, type Solid, type Strike } from './types';
import { bladeReach, HERO_DRAW, U } from './tune';

/** What the placer reads from a sim enemy (`State['enemies'][number]` satisfies it). */
export type SimFoe = { id: number; x: number; kind: Kind; hp?: number; armor?: boolean; ally?: boolean; atk?: { at: number; hit: number } };
/** Stakes (v5b): a foe winding up (sim `atk`) closes to this far in front of the hero (u) and swings so its smear
 *  lands on him at the sim's `hit` (blocked or dodged on cue, a hit off cue). */
export const STRIKE_GAP = 0.85;
const STRIKE_V = 7;
/** Farthest (u) a winding-up foe lunges from to reach him (one farther off is brought in from the frame's edge). */
const LUNGE_MAX = 8;
export type PlaceInput = {
  t: number;
  dt: number;
  travel: number;
  /** World-units shift shared with the hero (the choreographer's smoothed error against the sim). */
  drift: number;
  /** Where the sim says the hero is (u). Foes walk toward it, a share of the gap. */
  nominal?: number;
  enemies: readonly SimFoe[];
  hero: HeroPose;
  /** Hero feet at a future time (for victims meeting the blade). */
  predict(t: number): { x: number; y: number; grounded?: boolean };
  deathAt(id: number): number | undefined;
  strikeOf(id: number): Strike | undefined;
  /** Right edge of the view (world x): foes that appear inside it drop in from above. */
  viewRight: number;
  /** Hitstop: everything holds where it is (reactions still change on time). */
  frozen?: boolean;
  /** The director's verdict on a swing's victim: true = a spell or hound delivers it where it stands, false = the
   *  blade does (lunge, leap or chain), undefined = decide here. Keeps the hero's swings and the victims agreeing. */
  spell?(foeId: number, strikeId: number): boolean | undefined;
  /** v8: the boss room he fights in. Its doors are shut: the mob drops in over the walls and stays inside them. */
  room?: { x0: number; x1: number; y: number };
  /** v8 towers: the floor at run x (null on the road), and whether it is in the picture. Nobody appears on a floor in
   *  view, and nobody comes at him through one: they step out of a door on it. */
  storey?(x: number): Storey | null;
  seen?(x: number, y: number): boolean;
};
/** `spell`: this foe dies to a soul spell out of the blade's reach (Rite's spells deliver it where it stands; the
 *  placer leaves it walking until its death). `byAlly`: an allied gold hound is on it (the hound delivers it).
 *  `yank`: a blade victim too far to lunge (the frenzy cuts the whole screen): the chain drags it into the blade. */
export type Placed = FoePlace & { armor?: boolean; ally?: boolean; spell?: boolean; byAlly?: boolean; yank?: boolean };

const G = 34;
/** Seconds a killed foe waits for its swing before dying on its own; how long dead foes stay listed. */
const GONE_MAX = 0.7;
/** A foe that landed its blow (or shouldered past) barges on behind him at this speed (u/s), and is gone after
 *  BARGE_MAX s. */
const BARGE_V = 4.5;
const BARGE_MAX = 1.1;
const DEAD_KEEP = 1.2;
/** Bestiary's attack timing: the smear frame lands this long after the wind-up starts. */
const SMEAR_AT = 0.42;
/** A boss room's mob: how far (u) it keeps from the doors, and how high over the deck it drops in from. */
const ROOM_EDGE = 0.7,
  ROOM_DROP = 8;
/** Share of the sim gap a foe walks toward the hero on its own (hounds lope in the sim already). */
const WALK = 0.12;
/** Fastest a foe eases its locked-in drift or catches up with its sim place (u/s). */
const EASE_V = 0.8,
  CATCH_V = 2.4;
/** Crouch before a hop (s). */
const CROUCH = 0.12;
/** Where a victim's feet may be relative to the hero's at contact, per kind: [below, above] (u). */
const BAND: Partial<Record<Strike['kind'], [number, number]>> = {
  plunge: [-1.1, -0.15],
  aerial: [-1.0, 0.45],
  uppercut: [-0.3, 0.85],
  execute: [-0.5, 0.5],
};
const DEFAULT_BAND: [number, number] = [-0.6, 0.6];
/** A soul swing's victim farther than this from the blade (u) is the spell's to deliver, not the blade's. */
export const SOUL_REACH = 3.2;
const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0) => fr(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

type Leap = { strike: number; t0: number; x0: number; y0: number; ground: boolean; spell: boolean; ally: boolean; yank: boolean };
type Hop = { at: number; tx: number; ty: number };
type Track = {
  id: number;
  kind: Kind;
  /** World x anchor without drift: (travel + simX) * U. */
  ax: number;
  /** The drift this foe stands in (locked when it appears, eased toward the hero's after). */
  drift: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  air: boolean;
  /** The tier this foe keeps (a height it returns to). */
  lane: number;
  solidId: number;
  reaction: FoeReaction;
  since: number;
  goneAt: number;
  armor?: boolean;
  ally?: boolean;
  seen: number;
  leap?: Leap;
  hop?: Hop;
  nextHop: number;
  /** Knocked back by a swing it survived: walks again once landed. */
  knocked?: boolean;
  /** In the boss room with him; `wait`: still over its wall (not shown) until the sim brings it near or it is cut. */
  inside?: boolean;
  wait?: boolean;
  /** Last frame's sim place (its walk this frame is the change). */
  want?: number;
  /** v5b: its attack (sim time it connects), while it winds up, and the lunge that carries it onto him. */
  atk?: { at: number; hit: number };
  /** v6: when it vanished at its own blow (landed or shouldered past): it barges on past him instead of dying. */
  barge?: number;
  lunge?: { hit: number; t0: number; x0: number; y0: number; side: 1 | -1 };
  door?: Placed['door'];
};

export interface Placer {
  place(p: PlaceInput, level: RunLevel): Placed[];
  /** A boss room turned round (run/arena.ts): every foe stays where it is on screen, seen from the other side. */
  mirror(c: number): void;
  reset(): void;
  readonly size: number;
}

/** Standable tops at x (not buried under another solid), highest first. */
export function standable(level: RunLevel, x: number): Solid[] {
  const near = level.solids(x - 1, x + 1);
  const out: Solid[] = [];
  for (const s of near) {
    if (x < s.x0 || x > s.x1) continue;
    const y = topAt(s, x);
    // (half a foot from an edge is no ground, unless the next solid carries it on)
    const edge = x < s.x0 + 0.15 ? s.x0 : x > s.x1 - 0.15 ? s.x1 : null;
    if (edge !== null && !near.some((q) => q !== s && q.x0 <= edge + 0.02 && q.x1 >= edge - 0.02 && Math.abs(topAt(q, edge) - y) < 0.3)) continue;
    if (inside(near, x, y + 0.01, 0.95, 0.04)) continue;
    out.push(s);
  }
  return out.sort((a, b) => topAt(b, x) - topAt(a, x));
}

/** The least gap (u, feet to feet) a victim keeps from the hero at contact: his half width, half a hero-width of air
 *  and its own half width. He never wears a foe at the blade (v3-iter4 #1: he vanished into the brute). */
export const CONTACT_GAP = 0.25 * HERO_DRAW + 0.3 + 0.3;
/** How far ahead of the hero's feet a swing's victim stands at contact (the `order`-th victim a little further). */
export const bladeAhead = (st: { reach?: number }, order: number) => {
  const reach = bladeReach(st);
  return clamp(reach * 0.78 + order * 0.32, CONTACT_GAP, reach + 0.3);
};

/** Where a victim's feet must be when its swing connects: in front of the hero's predicted feet, inside the kind's
 *  band, on its own tier when that tier is there (else in the air: it leapt). Exported for tests. */
export function bladePoint(
  st: Pick<Strike, 'kind' | 'reach'>,
  hero: { x: number; y: number },
  face: 1 | -1,
  order: number,
  ownY: number,
  surfaceY: number | null,
): { x: number; y: number; ground: boolean } {
  const ahead = bladeAhead(st, order);
  const [lo, hi] = BAND[st.kind] ?? DEFAULT_BAND;
  const x = hero.x + face * ahead;
  if (surfaceY !== null && surfaceY >= hero.y + lo && surfaceY <= hero.y + hi) return { x, y: surfaceY, ground: true };
  return { x, y: clamp(ownY, hero.y + lo, hero.y + hi), ground: false };
}

export function createPlacer(): Placer {
  const tracks = new Map<number, Track>();

  /** The surface near x closest to `lane`; searches sideways over gaps (returns the x it settled on). */
  function surfaceFor(level: RunLevel, x: number, lane: number, reach = 3.2): { s: Solid; x: number } | null {
    for (const dx of [0, -0.6, 0.6, -1.3, 1.3, -2.2, 2.2, -3.2, 3.2]) {
      if (Math.abs(dx) > reach) break;
      const list = standable(level, x + dx);
      if (!list.length) continue;
      let best = list[0];
      for (const s of list) if (Math.abs(topAt(s, x + dx) - lane) < Math.abs(topAt(best, x + dx) - lane)) best = s;
      return { s: best, x: x + dx };
    }
    return null;
  }
  /** The top at exactly x nearest `near` (no sideways search), or null over a gap. */
  function topNear(level: RunLevel, x: number, near: number): number | null {
    const list = standable(level, x);
    if (!list.length) return null;
    let best = topAt(list[0], x);
    for (const s of list) if (Math.abs(topAt(s, x) - near) < Math.abs(best - near)) best = topAt(s, x);
    return best;
  }

  /** Bring it in by the door of floor `q` nearest `x` (past `min`): false when there is none. */
  function enter(tr: Track, q: Storey, x: number, t: number, min = -Infinity): boolean {
    const d = doorNear(q, x, min) ?? doorNear(q, x);
    if (d === null) return false;
    tr.x = d;
    tr.y = tr.lane = q.y;
    tr.vx = tr.vy = 0;
    tr.air = false;
    tr.hop = undefined;
    tr.want = undefined;
    tr.door = { x: d, y: q.y, at: t };
    return true;
  }
  const off = (q: Storey, x: number) => x < q.x0 || x >= q.x1;

  /** Ground a body already stands on, headroom or not: it squeezes on under a pipe a man would slide below. */
  function under(level: RunLevel, x: number, y: number): number | null {
    for (const s of level.solids(x - 0.1, x + 0.1)) if (x >= s.x0 && x <= s.x1 && Math.abs(topAt(s, x) - y) < 0.05) return topAt(s, x);
    return null;
  }

  function setReaction(tr: Track, r: FoeReaction, since: number) {
    if (r === tr.reaction) return;
    tr.reaction = r;
    tr.since = since;
  }

  /** Ballistic step toward the surface under x; lands on the tier nearest the fall. */
  function fall(tr: Track, level: RunLevel, dt: number) {
    tr.vy -= G * dt;
    tr.x += tr.vx * dt;
    tr.y += tr.vy * dt;
    if (tr.vy > 0) return;
    // (any top stops it, one under a pipe too)
    const list = level.solids(tr.x - 0.1, tr.x + 0.1).filter((s) => tr.x >= s.x0 && tr.x <= s.x1);
    for (const s of list.sort((a, b) => topAt(b, tr.x) - topAt(a, tr.x))) {
      const ty = topAt(s, tr.x);
      if (ty <= tr.y + 0.02 && ty >= tr.y + tr.vy * dt - 0.3) {
        tr.y = ty;
        tr.vy = 0;
        tr.vx = 0;
        tr.air = false;
        tr.lane = ty;
        tr.solidId = s.id;
        return;
      }
    }
    // Nothing under it for a long way: it is gone into the abyss (kept from falling forever).
    if (tr.y < tr.lane - 12) {
      tr.y = tr.lane;
      tr.vy = 0;
      tr.air = false;
    }
  }

  return {
    place(p, level) {
      const out: Placed[] = [];
      const live = new Set<number>();
      const dt = p.frozen ? 0 : p.dt;
      const nominal = p.nominal ?? p.hero.x;
      for (const e of p.enemies) {
        if (e.hp !== undefined && e.hp <= 0) continue;
        live.add(e.id);
        const ax = (p.travel + e.x) * U;
        let tr = tracks.get(e.id);
        // One left past the far door when the room shut comes in over the wall like the rest of them.
        if (tr && p.room && !tr.inside && !tr.leap && tr.x > p.room.x1 - ROOM_EDGE) {
          tracks.delete(e.id);
          tr = undefined;
        }
        if (!tr) {
          const x = ax + p.drift + WALK * Math.max(0, ax - nominal);
          // A new foe takes a tier: any of the open tops there (the hero's height is likeliest).
          const list = standable(level, x);
          let lane = p.hero.y;
          if (list.length) {
            const tops = list.map((s) => topAt(s, x));
            const r = hash(e.id, 3);
            let near = tops[0];
            for (const y of tops) if (Math.abs(y - p.hero.y) < Math.abs(near - p.hero.y)) near = y;
            // Mostly the hero's height; sometimes a tier above or below it (they hop over to meet him).
            const others = tops.filter((y) => y !== near && Math.abs(y - p.hero.y) < 2.3);
            lane = r < 0.62 || !others.length ? near : others[Math.floor(hash(e.id, 5) * others.length) % others.length];
          }
          tr = {
            id: e.id,
            kind: e.kind,
            ax,
            drift: p.drift,
            x,
            y: lane,
            vx: 0,
            vy: 0,
            air: false,
            lane,
            solidId: -1,
            reaction: 'advance',
            since: p.t,
            goneAt: Infinity,
            seen: p.t,
            nextHop: p.t + 1 + 2 * hash(e.id, 9),
          };
          const sf = surfaceFor(level, tr.x, lane);
          if (sf) {
            tr.x = sf.x;
            tr.y = topAt(sf.s, sf.x);
            tr.lane = tr.y;
            tr.solidId = sf.s.id;
          }
          // Spawned on screen: drop in from above (in a tower, by the door).
          const on = p.storey?.(tr.x);
          if (on) {
            if (p.seen?.(tr.x, on.y)) enter(tr, on, tr.x, p.t);
          } else if (tr.x < p.viewRight - 0.5) {
            tr.y += 5;
            tr.air = true;
          }
          if (p.room) {
            tr.inside = tr.wait = true;
            tr.x = Math.min(x, p.room.x1 - ROOM_EDGE);
            tr.y = p.room.y + ROOM_DROP;
            tr.lane = p.room.y;
            tr.air = true;
          }
          tracks.set(e.id, tr);
        }
        tr.ax = ax;
        tr.atk = e.atk;
        tr.armor = e.armor;
        tr.ally = e.ally;
        tr.seen = p.t;
        tr.goneAt = Infinity;
      }
      // Foes the sim no longer lists wait (in place) for their swing, then die or vanish.
      for (const [id, tr] of tracks) {
        if (live.has(id)) continue;
        if (tr.goneAt === Infinity) tr.goneAt = p.t;
        const death = p.deathAt(id);
        const deadFor = death !== undefined ? p.t - death : p.t - tr.goneAt - 0.08;
        const gone = tr.barge !== undefined ? p.t - tr.barge > BARGE_MAX : p.t - tr.goneAt > GONE_MAX;
        if (deadFor > DEAD_KEEP || (death === undefined && gone) || p.t < tr.goneAt - 0.5) tracks.delete(id);
      }
      const face = heroFace(p.hero);
      for (const tr of tracks.values()) {
        const listed = live.has(tr.id);
        const death = p.deathAt(tr.id);
        const st = p.strikeOf(tr.id);
        // v6: a foe that vanished at its own blow's hit (it landed on him, or shouldered past just after a hit) was
        // never killed: it barges on past him and away, never a death.
        if (!listed && death === undefined && tr.atk && !tr.barge && Math.abs(tr.goneAt - tr.atk.hit) < 0.2) tr.barge = tr.goneAt;
        const dead = (death !== undefined && p.t >= death) || (!listed && p.t - tr.goneAt > 0.08 && death === undefined && !tr.barge);
        // A victim keeps closing on the blade until its contact; the frame that reaches the contact finishes the move
        // (it dies, or flinches, exactly at the blade).
        let closing =
          !!st &&
          tr.reaction !== 'dead' &&
          tr.reaction !== 'flinch' &&
          st.contactAt - p.t <= Math.max(0.12, Math.min(SMEAR_AT, st.contactAt - st.startAt + 0.05)) &&
          (p.t < st.contactAt || tr.leap?.strike === st.id);
        if (closing && st && (!tr.leap || tr.leap.strike !== st.id)) {
          // First sight of its swing: a soul's far victim is the spell's; everyone else comes to the blade.
          const hc = p.predict(st.contactAt);
          const on = p.storey?.(hc.x);
          if (on && off(on, tr.x) && !p.spell?.(tr.id, st.id)) enter(tr, on, hc.x + face * bladeReach(st), p.t);
          const far = Math.hypot(tr.x - (hc.x + face * bladeReach(st)), tr.y - hc.y) > SOUL_REACH;
          let ally = false;
          if (far) for (const o of tracks.values()) if (o.ally && Math.abs(o.x - tr.x) < 1.6) ally = true;
          const said = p.spell?.(tr.id, st.id);
          const away = said ?? ((!!st.soul && far) || ally);
          tr.leap = { strike: st.id, t0: p.t, x0: tr.x, y0: tr.y, ground: false, spell: away, ally: ally && away, yank: far && !away };
          if (!away) tr.hop = undefined;
        }
        const spell = !!tr.leap?.spell && tr.leap.strike === st?.id;
        const byAlly = spell && !!tr.leap?.ally;
        if (spell) closing = false;
        // (over the wall of a boss room: it comes in when the sim has it inside, or for the blade or its own blow)
        if (tr.wait && p.room) {
          const inX = tr.ax + tr.drift + WALK * Math.max(0, tr.ax - nominal);
          if (dead) {
            tracks.delete(tr.id);
            continue;
          }
          if (!st && !tr.atk && inX > p.room.x1 - ROOM_EDGE) continue;
          tr.wait = false;
          tr.x = clamp(inX, p.room.x0 + ROOM_EDGE, p.room.x1 - ROOM_EDGE);
          tr.vy = -6;
          if (tr.leap) tr.leap = { ...tr.leap, x0: tr.x, y0: tr.y, yank: false };
        }
        if (closing && st && tr.leap) {
          // ---- delivered to the blade ----
          setReaction(tr, 'attack', st.contactAt - SMEAR_AT);
          const hc = p.predict(st.contactAt);
          const order = Math.max(0, st.victims.indexOf(tr.id));
          const ahead = hc.x + face * bladeAhead(st, order);
          const bp = bladePoint(st, hc, face, order, tr.y, topNear(level, ahead, tr.y));
          const L = tr.leap;
          const span = Math.max(1e-3, st.contactAt - L.t0);
          const s = clamp((p.t - L.t0) / span, 0, 1);
          const px = tr.x,
            py = tr.y;
          if (L.yank) {
            // Dragged in on the chain: snapped toward the blade, fastest at the start.
            const e = 1 - (1 - s) * (1 - s);
            tr.x = L.x0 + (bp.x - L.x0) * e;
            tr.y = L.y0 + (bp.y - L.y0) * e + 0.4 * Math.sin(Math.PI * e);
            tr.air = true;
          } else if (bp.ground && Math.abs(bp.y - L.y0) < 0.25) {
            // A lunge along its own tier: accelerating into the blade.
            const e = s * s * (3 - 2 * s);
            tr.x = L.x0 + (bp.x - L.x0) * e;
            const ty = topNear(level, tr.x, bp.y);
            tr.y = ty !== null && Math.abs(ty - bp.y) < 0.3 ? ty : L.y0 + (bp.y - L.y0) * e;
            tr.air = false;
          } else {
            // A leap at the hero: the arc's start is fixed, its end tracks the blade, so it meets on time.
            const bump = clamp(0.3 + 0.22 * Math.abs(bp.x - L.x0), 0.3, 1.1) * (bp.y > L.y0 + 0.8 ? 0.5 : 1);
            tr.x = L.x0 + (bp.x - L.x0) * s;
            tr.y = L.y0 + (bp.y - L.y0) * s + bump * 4 * s * (1 - s);
            tr.air = !bp.ground || s < 1;
          }
          if (p.dt > 0) {
            tr.vx = (tr.x - px) / p.dt;
            tr.vy = (tr.y - py) / p.dt;
          }
          if (dead) {
            setReaction(tr, 'dead', death ?? p.t);
            tr.leap = undefined;
            // Its leap tracked the blade, so it moved with the hero: dying with that momentum it rode along beside him
            // (v3-iter4 #8: the knight on the rope). It keeps a little carry and the blow throws it off him.
            tr.vx = p.hero.vx * 0.2;
            tr.vy = Math.min(tr.vy, 0) * 0.3;
          }
        } else if (dead) {
          if (tr.reaction !== 'dead') setReaction(tr, 'dead', death ?? p.t);
        } else if (st && !spell && p.t >= st.contactAt && p.t < st.contactAt + 0.3) {
          // ---- survived the swing: knocked back, then falls to a tier ----
          if (tr.reaction !== 'flinch') {
            setReaction(tr, 'flinch', st.contactAt);
            tr.leap = undefined;
            tr.knocked = true;
            tr.vx = face * (1.6 + st.weight * 0.7);
            tr.vy = tr.air ? 1.5 : 2.4;
            tr.air = true;
          }
          if (dt > 0 && tr.air) fall(tr, level, dt);
        } else if (tr.barge !== undefined && !tr.ally) {
          // ---- barging past him after its blow (v6): it shoulders on through, behind him, and off ----
          tr.lunge = undefined;
          if (tr.reaction !== 'advance') setReaction(tr, 'advance', p.t);
          tr.vx = -BARGE_V;
          tr.x -= BARGE_V * dt;
          if (tr.air) {
            if (dt > 0) fall(tr, level, dt);
          } else {
            const here = topNear(level, tr.x, tr.lane);
            if (here === null || here < tr.y - 0.05) {
              tr.air = true;
              tr.vy = 0;
            } else tr.y = here;
          }
        } else if (tr.atk && !tr.ally && !spell && p.t <= tr.atk.hit + 0.05) {
          // ---- winding up (Stakes v5b): it lunges onto his front so its smear lands on him at the sim's hit ----
          const a = tr.atk;
          if (tr.lunge?.hit !== a.hit) {
            // A foe left far off (the hero fell behind the sim off cue, or it took another tier out of view) comes in
            // from just past the frame's right edge instead: every blow that lands has its attacker on screen.
            const edge = p.viewRight + 0.6;
            const to = p.predict(a.hit),
              on = p.storey?.(to.x);
            if (on) {
              // (in a tower: out of the door ahead of him, when it is on another floor)
              if (off(on, tr.x)) enter(tr, on, to.x + 2, p.t, to.x + 0.5);
            } else if (Math.abs(tr.x - p.hero.x) > LUNGE_MAX && (tr.x > edge || tr.x < p.hero.x - LUNGE_MAX)) {
              tr.x = Math.min(edge, p.hero.x + LUNGE_MAX);
              tr.y = p.hero.y + 0.6;
              tr.drift = p.drift;
            }
            tr.lunge = { hit: a.hit, t0: p.t, x0: tr.x, y0: tr.y, side: tr.x >= p.hero.x ? 1 : -1 };
          }
          const L = tr.lunge;
          // (aimed at the live hero, led by his run: the eased lunge converges on him exactly at the hit)
          const left = Math.max(0, a.hit - p.t);
          const hc = p.predict(a.hit);
          // (the side it came from, fixed at the lunge's start: his run passing its start must not swap it behind him)
          const side = L.side;
          // (an airborne hero is met in the air: it leaps at where he will be)
          const tx = p.hero.x + p.hero.vx * left + side * STRIKE_GAP,
            ty = left < 0.12 ? p.hero.y : hc.y;
          const k = clamp((p.t - L.t0) / Math.max(0.05, a.hit - L.t0), 0, 1);
          const e = k * k * (3 - 2 * k);
          const px = tr.x,
            py = tr.y;
          tr.x = L.x0 + (tx - L.x0) * e;
          // (never through him: if his run outpaces the lead it stays on its own side, so the blow comes from there)
          if (k > 0.5) tr.x = side > 0 ? Math.max(tr.x, p.hero.x + STRIKE_GAP * 0.8) : Math.min(tr.x, p.hero.x - STRIKE_GAP * 0.8);
          const bump = Math.abs(ty - L.y0) > 0.3 || Math.abs(tx - L.x0) > 2.5 ? clamp(0.4 + 0.25 * Math.abs(tx - L.x0), 0.4, 1.4) : 0;
          tr.y = L.y0 + (ty - L.y0) * e + bump * 4 * e * (1 - e);
          tr.air = (bump > 0 && k < 1) || Math.abs(tr.y - (topNear(level, tr.x, tr.y) ?? tr.y)) > 0.05;
          if (p.dt > 0) {
            tr.vx = (tr.x - px) / p.dt;
            tr.vy = (tr.y - py) / p.dt;
          }
          tr.hop = undefined;
          tr.reaction = 'attack';
          tr.since = a.hit - SMEAR_AT;
          if (!tr.air) tr.lane = tr.y;
        } else {
          // ---- walking its tier ----
          if (tr.lunge) {
            // its blow is over: it falls back to a tier and walks on
            tr.lunge = undefined;
            if (tr.air) tr.vy = Math.min(tr.vy, 0);
          }
          if (!spell) tr.leap = undefined;
          // Ease the locked drift toward the hero's (absorbed into the walk), then walk toward the sim's place.
          tr.drift += clamp(p.drift - tr.drift, -EASE_V * dt, EASE_V * dt);
          // A foe winding up comes to the hero's front instead (the sim holds it at his feet, behind the drawn hero).
          const striking = !!tr.atk && !tr.ally && tr.x > p.hero.x - 0.5 && p.t < tr.atk.hit + 0.15;
          const want = striking ? p.hero.x + STRIKE_GAP : tr.ax + tr.drift + WALK * Math.max(0, tr.ax - nominal);
          if (tr.air || tr.hop) tr.want = want;
          if (tr.air) {
            if (dt > 0) fall(tr, level, dt);
            if (!tr.air) tr.knocked = false;
            if (!tr.knocked) setReaction(tr, 'advance', p.t);
          } else if (tr.hop) {
            // Crouched at the lip, then the hop.
            if (p.t >= tr.hop.at) {
              const T = 0.34;
              const h = tr.hop;
              tr.vx = (h.tx - tr.x) / T;
              tr.vy = (h.ty - tr.y + (G * T * T) / 2) / T;
              tr.air = true;
              tr.hop = undefined;
              setReaction(tr, 'advance', p.t);
            } else setReaction(tr, 'idle', p.t);
          } else {
            // Walk with the sim's place (its own steady pace) and close any leftover gap at a walker's speed.
            const dw = tr.want === undefined || striking ? 0 : want - tr.want;
            const v = striking ? STRIKE_V : CATCH_V;
            const nx = tr.x + dw + clamp(want - (tr.x + dw), -v * dt, v * dt);
            tr.want = want;
            const here = topNear(level, nx, tr.lane) ?? under(level, nx, tr.y);
            const far = Math.abs(nx - p.hero.x) > 3.5;
            if (here === null || here < tr.y - 0.05) {
              // Off the edge: step off and fall to whatever is below.
              tr.vx = dt > 0 ? (nx - tr.x) / dt : 0;
              tr.x = nx;
              tr.air = true;
              tr.vy = 0;
            } else if (here > tr.y + 0.45 && far) {
              // A step up too tall to walk: crouch, then hop onto it.
              tr.hop = { at: p.t + CROUCH, tx: nx + 0.4, ty: here };
              setReaction(tr, 'idle', p.t);
            } else {
              tr.x = nx;
              tr.y = here;
              tr.lane = here;
              // A foe on another tier hops over to the hero's as he closes in (a crouch first, never right in front
              // of him: by then it leaps at him instead).
              const dxh = tr.x - p.hero.x;
              if (dxh > 3.2 && dxh < 11 && p.hero.grounded && Math.abs(tr.y - p.hero.y) > 0.8 && p.t >= tr.nextHop && tr.kind !== 'wraith' && !tr.ally) {
                tr.nextHop = p.t + 0.7 + 0.6 * hash(tr.id, Math.floor(p.t * 4));
                const tx = tr.x - 1.0;
                let best: number | null = null;
                for (const q of standable(level, tx)) {
                  const y = topAt(q, tx);
                  if (Math.abs(y - tr.y) < 0.5 || Math.abs(y - tr.y) > 2.4) continue;
                  if (Math.abs(y - p.hero.y) >= Math.abs(tr.y - p.hero.y) - 0.3) continue;
                  if (best === null || Math.abs(y - p.hero.y) < Math.abs(best - p.hero.y)) best = y;
                }
                if (best !== null) {
                  tr.hop = { at: p.t + CROUCH, tx, ty: best };
                  setReaction(tr, 'idle', p.t);
                }
              }
              if (striking && !tr.hop) {
                // its swing: the smear frame lands at the sim's hit
                tr.reaction = 'attack';
                tr.since = tr.atk!.hit - SMEAR_AT;
              } else if (!tr.hop) setReaction(tr, Math.abs(tr.x - p.hero.x) < 1.6 && tr.x >= p.hero.x - 0.5 ? 'attack' : 'advance', p.t);
            }
          }
          const sid = standable(level, tr.x).find((q) => Math.abs(topAt(q, tr.x) - tr.y) < 0.05);
          if (sid) tr.solidId = sid.id;
        }
        if (p.room && tr.inside) {
          tr.x = clamp(tr.x, p.room.x0 + ROOM_EDGE, p.room.x1 - ROOM_EDGE);
          if (tr.y < p.room.y) tr.y = p.room.y;
        }
        const wraith = tr.kind === 'wraith';
        const float = wraith && tr.reaction !== 'dead' && !tr.leap ? 1.05 + 0.25 * Math.sin(p.t * 3 + tr.id) : 0;
        out.push({
          id: tr.id,
          kind: tr.kind,
          x: tr.x,
          y: tr.y + float,
          solidId: tr.solidId,
          facing: tr.ally ? 1 : tr.barge !== undefined || tr.x >= p.hero.x ? -1 : 1,
          reaction: tr.reaction,
          reactionS: Math.max(0, p.t - tr.since),
          ...(tr.air || tr.leap ? { vx: tr.vx, vy: tr.vy } : {}),
          ...(tr.armor !== undefined ? { armor: tr.armor } : {}),
          ...(tr.ally ? { ally: true } : {}),
          ...(tr.door ? { door: tr.door } : {}),
          ...(byAlly ? { byAlly: true } : spell ? { spell: true } : {}),
          ...(tr.leap?.yank && tr.leap.strike === st?.id && tr.reaction !== 'dead' ? { yank: true } : {}),
        });
      }
      return out;
    },
    mirror(c) {
      for (const tr of tracks.values()) {
        tr.x = 2 * c - tr.x;
        tr.vx = -tr.vx;
        // (it walks on to where the sim has it from here; no jump, no old lunge or hop)
        tr.want = tr.hop = tr.lunge = undefined;
        if (tr.leap) tr.leap = { ...tr.leap, x0: 2 * c - tr.leap.x0 };
      }
    },
    reset() {
      tracks.clear();
    },
    get size() {
      return tracks.size;
    },
  };
}
