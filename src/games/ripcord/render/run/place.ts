// Foe placement (owner: Run): puts the sim's enemies into the platform world. A foe's x comes from the sim (screen
// fraction → world units, sharing the hero's drift so distances read right); its y is a surface at that x. Each foe
// keeps a tier: it walks along it, steps or falls to the nearest one at a gap, hops up with a little arc, and wraiths
// float. Victims slide into the blade's reach just before their swing connects, and foes the sim already killed
// stay on stage (still advancing) until their swing lands. Pure: no DOM, no clock but the frame's.
import type { Kind } from '../../sim/types';
import type { RunLevel } from './level';
import { inside, topAt } from './physics';
import type { FoePlace, FoeReaction, HeroPose, Solid, Strike } from './types';
import { U } from './tune';

/** What the placer reads from a sim enemy (`State['enemies'][number]` satisfies it). */
export type SimFoe = { id: number; x: number; kind: Kind; hp?: number; armor?: boolean; ally?: boolean };
export type PlaceInput = {
  t: number;
  dt: number;
  travel: number;
  /** World-units shift shared with the hero (the choreographer's smoothed error against the sim). */
  drift: number;
  enemies: readonly SimFoe[];
  hero: HeroPose;
  /** Hero feet at a future time (for victims sliding into reach). */
  predict(t: number): { x: number; y: number };
  deathAt(id: number): number | undefined;
  strikeOf(id: number): Strike | undefined;
  /** Right edge of the view (world x): foes that appear inside it drop in from above. */
  viewRight: number;
};
export type Placed = FoePlace & { armor?: boolean; ally?: boolean };

const G = 34;
/** Seconds a killed foe waits for its swing before dying on its own; how long dead foes stay listed. */
const GONE_MAX = 0.7;
const DEAD_KEEP = 1.2;
/** Seconds before contact a victim starts sliding into reach. */
const MAGNET_S = 0.42;
const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0) => fr(Math.sin(a * 12.9898 + b * 78.233) * 43758.5453);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (u: number) => {
  const q = clamp(u, 0, 1);
  return q * q * (3 - 2 * q);
};

type Track = {
  id: number;
  kind: Kind;
  /** World x anchor without drift: (travel + simX) * U. */
  ax: number;
  x: number;
  y: number;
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
};

export interface Placer {
  place(p: PlaceInput, level: RunLevel): Placed[];
  reset(): void;
  readonly size: number;
}

/** Standable tops at x (not buried under another solid), highest first. */
export function standable(level: RunLevel, x: number): Solid[] {
  const near = level.solids(x - 1, x + 1);
  const out: Solid[] = [];
  for (const s of near) {
    if (x < s.x0 + 0.15 || x > s.x1 - 0.15) continue;
    const y = topAt(s, x);
    if (inside(near, x, y + 0.01, 0.95, 0.04)) continue;
    out.push(s);
  }
  return out.sort((a, b) => topAt(b, x) - topAt(a, x));
}

export function createPlacer(): Placer {
  const tracks = new Map<number, Track>();

  /** The surface near x closest to `lane`; searches sideways over gaps (returns the x it settled on). */
  function surfaceFor(level: RunLevel, x: number, lane: number): { s: Solid; x: number } | null {
    for (const dx of [0, -0.6, 0.6, -1.3, 1.3, -2.2, 2.2, -3.2, 3.2]) {
      const list = standable(level, x + dx);
      if (!list.length) continue;
      let best = list[0];
      for (const s of list) if (Math.abs(topAt(s, x + dx) - lane) < Math.abs(topAt(best, x + dx) - lane)) best = s;
      return { s: best, x: x + dx };
    }
    return null;
  }

  function reactionOf(tr: Track, p: PlaceInput, simX: number | null): FoeReaction {
    const death = p.deathAt(tr.id);
    if (death !== undefined && p.t >= death) return 'dead';
    if (simX === null && p.t - tr.goneAt > 0.08 && death === undefined) return 'dead';
    const st = p.strikeOf(tr.id);
    if (st && p.t >= st.contactAt && p.t < st.contactAt + 0.3) return 'flinch';
    if (Math.abs(tr.x - p.hero.x) < 1.6 && tr.x >= p.hero.x - 0.5) return 'attack';
    return 'advance';
  }

  return {
    place(p, level) {
      const out: Placed[] = [];
      const live = new Set<number>();
      for (const e of p.enemies) {
        if (e.hp !== undefined && e.hp <= 0) continue;
        live.add(e.id);
        const ax = (p.travel + e.x) * U;
        let tr = tracks.get(e.id);
        if (!tr) {
          // A new foe takes a tier: mostly the hero's, sometimes the one above or below.
          const r = hash(e.id, 3);
          const list = standable(level, ax + p.drift);
          const route = p.hero.y;
          let lane = route;
          if (list.length > 1) {
            const sorted = list.map((s) => topAt(s, ax + p.drift));
            if (r < 0.2) lane = sorted[0];
            else if (r < 0.38) lane = sorted[sorted.length - 1];
          }
          tr = {
            id: e.id,
            kind: e.kind,
            ax,
            x: ax + p.drift,
            y: lane,
            vy: 0,
            air: false,
            lane,
            solidId: -1,
            reaction: 'advance',
            since: p.t,
            goneAt: Infinity,
            seen: p.t,
          };
          const sf = surfaceFor(level, tr.x, lane);
          if (sf) {
            tr.y = topAt(sf.s, sf.x);
            tr.lane = tr.y;
            tr.solidId = sf.s.id;
          }
          // Spawned on screen: drop in from above.
          if (tr.x < p.viewRight - 0.5) {
            tr.y += 5;
            tr.air = true;
          }
          tracks.set(e.id, tr);
        }
        tr.ax = ax;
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
        if (deadFor > DEAD_KEEP || (death === undefined && p.t - tr.goneAt > GONE_MAX) || p.t < tr.goneAt - 0.5) tracks.delete(id);
      }
      for (const tr of tracks.values()) {
        const listed = live.has(tr.id);
        // x: the sim's, shifted with the hero; victims slide to where the blade connects.
        let x = tr.ax + p.drift;
        const st = p.strikeOf(tr.id);
        if (st && tr.reaction !== 'dead') {
          const lead = st.contactAt - p.t;
          if (lead < MAGNET_S && lead > -0.35) {
            const at = p.predict(Math.max(p.t, st.contactAt));
            const reach = st.reach ?? 1.8;
            const k = lead >= 0 ? smooth(1 - lead / MAGNET_S) : smooth(1 + lead / 0.35);
            x += (at.x + reach - x) * k;
          }
        }
        const reaction = reactionOf(tr, p, listed ? tr.ax : null);
        if (reaction !== tr.reaction) {
          tr.reaction = reaction;
          tr.since = p.t;
        }
        if (reaction !== 'dead') {
          tr.x = x;
          const sf = surfaceFor(level, x, tr.lane);
          if (sf) {
            tr.x = sf.x;
            const ty = topAt(sf.s, sf.x);
            tr.solidId = sf.s.id;
            if (!tr.air && ty > tr.y + 0.05) {
              // Step or hop up onto the higher tier.
              if (ty - tr.y < 0.45) tr.y = ty;
              else {
                tr.vy = Math.sqrt(2 * G * (ty - tr.y + 0.35));
                tr.air = true;
              }
            } else if (!tr.air && ty < tr.y - 0.05) {
              tr.air = true;
              tr.vy = 0;
            }
            if (tr.air) {
              tr.vy -= G * p.dt;
              tr.y += tr.vy * p.dt;
              if (tr.vy <= 0 && tr.y <= ty) {
                tr.y = ty;
                tr.vy = 0;
                tr.air = false;
              }
            }
            if (!tr.air) {
              tr.y = ty;
              tr.lane = ty;
            }
          }
        }
        const wraith = tr.kind === 'wraith';
        const float = wraith && reaction !== 'dead' ? 1.05 + 0.25 * Math.sin(p.t * 3 + tr.id) : 0;
        out.push({
          id: tr.id,
          kind: tr.kind,
          x: tr.x,
          y: tr.y + float,
          solidId: tr.solidId,
          facing: tr.ally ? 1 : tr.x >= p.hero.x ? -1 : 1,
          reaction,
          reactionS: Math.max(0, p.t - tr.since),
          ...(tr.air ? { vy: tr.vy } : {}),
          ...(tr.armor !== undefined ? { armor: tr.armor } : {}),
          ...(tr.ally ? { ally: true } : {}),
        });
      }
      return out;
    },
    reset() {
      tracks.clear();
    },
    get size() {
      return tracks.size;
    },
  };
}
