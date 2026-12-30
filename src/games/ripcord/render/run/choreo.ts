// The runner (owner: Run): how the hero crosses the level. He runs with the rider's legs along the level's one main
// route (`Solid.main`) and leaves the ground only when there is a reason: a gap, a step, a crate, his cord, a heavy
// blow. On his feet his speed is the sim's, eased toward where the sim says he is; everything else is a short act with
// a start, an end and a closed-form path between them, so nothing is searched for, corrected or hauled back, and the
// future is this same machine run ahead (`predict`). Pure and deterministic.
import type { HeroPose, Move, SlopKind, Solid } from './types';
import type { RunLevel } from './level';
import { clamp, ease, hash, slopeOf, topAt } from './physics';
import { BODY, GRAV_DOWN, GRAV_UP, HALF, REACH, SLIDE_H } from './tune';

const TAU = Math.PI * 2;
/** How far (u) of the route he looks at. */
const LOOK = 20;
/** Tops this close in height run on into each other (u). */
const FLUSH = 0.35;
/** A step taller than this (u) is climbed, not jumped. */
const CLIMB = 2.3;
/** He lands at least this far (u) past a lip. */
const LIP = 0.4;
/** ...and this far short of what stands on the far side, so he has a stride to jump or slide from. */
const RUN_UP = 1;
/** Running: how fast his speed follows (1/s), and the braking (u/s²) in front of what stands in the road. */
const RUN_K = 8,
  BRAKE = 24;
/** A fall this far (u) buckles his knees, and one this far he rolls out of. */
const SQUASH_H = 1.7,
  ROLL_H = 3.3;
/** His cord: the throw (s), and the speed it hauls him at (u/s). */
export const CORD_S = 0.14;
const HAUL_V = 15;
/** The swing's speed at its ends against its average (1 = the same all along). */
const SWING_K = 0.22;
/** Past this much slop (0..1) the flourishes stop and he stumbles, at most this often (s). */
const SLOP_ON = 0.3,
  STUMBLE_EVERY = 3;

export type Halt = { x: number; x0: number; y: number };
export type Drive = {
  /** Where the sim says the hero is (u), and its speed (u/s). */
  nominal: number;
  speed: number;
  /** 0 = recovery (light, smooth), 1 = hardest work. */
  intensity: number;
  /** 0..1 share of the run's speed he keeps right now (a clang jars him). */
  plant?: number;
  /** His feet may not pass this x on the ground (a shut gate). */
  cap?: number;
  /** 0..1: how far off the cue the rider has been: no flips, jumps that fall short, trips on open ground. */
  slop?: number;
  /** Something stands in the road (a heavy). He runs up to `x` on the clear deck that starts at `x0`, `y` high, and
   *  stands there until it is lifted. */
  halt?: Halt;
};

export interface Choreo {
  /** Advance to render time t and return the pose. */
  step(t: number, d: Drive): HeroPose;
  pose(): HeroPose;
  /** Feet position at time t ≥ now, if nothing changes. */
  predict(t: number): { x: number; y: number; grounded: boolean };
  /** Where the air move he is in comes down. */
  landing(): { x: number; y: number } | null;
  /** A heavy blow connects at time `at`: with clear ground ahead he leaps into it and lands on it. */
  attack(at: number, x: number, y: number, weight: number): void;
  /** Thrown back: by a prop or a gate (`clipped`), or `hurt` by a foe's landed blow. */
  knock(kind?: 'clipped' | 'hurt', dir?: number): void;
  /** Clear a blow: a hop over it or a roll under it. False when he is mid-move or has no ground for it. */
  dodge(kind: 'hop' | 'roll'): boolean;
  /** Where his feet are when he runs over x, or null when x is behind him or under the move he is in. */
  footing(x: number): { x: number; y: number } | null;
  /** The level past x was cut open: look again. */
  replan(x: number): void;
  /** Start over at x (cold start or seek). */
  reset(t: number, x: number, speed: number): void;
}

/** One move off his ordinary run. `path`: how x and y go from the start to the end over `T` seconds. */
type Act = {
  move: Move;
  T: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  path: 'arc' | 'ground' | 'vault' | 'line' | 'lip' | 'swing' | 'zip';
  /** arc: how far it rises over y0. vault: over its higher end. */
  rise?: number;
  /** arc: x he must not pass before `tc` (the lip he is jumping onto). */
  xc?: number;
  tc?: number;
  spin?: number;
  slop?: SlopKind;
  dir?: number;
  /** swing: the anchor, the cord's length and its two angles (radians from straight down). */
  ax?: number;
  ay?: number;
  r?: number;
  a0?: number;
  a1?: number;
  /** His cord flies out (`throw`) to this point, or holds him on it. */
  cord?: { x: number; y: number; throw?: boolean };
  /** He leaves it at this speed (u/s); absent: the speed he came with. */
  v1?: number;
};
type State = {
  t: number;
  x: number;
  y: number;
  v: number;
  /** The act he is in, and what follows it. */
  acts: Act[];
  /** Seconds into acts[0]. */
  at: number;
  /** Left over from a small step he ran across (u), easing out. */
  off: number;
  stumbled: number;
};
/** What lies ahead: the main route left to right, and what stands on it. */
type Route = { main: Solid[]; over: Solid[]; hooks: Array<{ x: number; y: number; h: number; swing: boolean }>; from: number; to: number };

const riseT = (h: number) => Math.sqrt((2 * Math.max(0, h)) / GRAV_UP);
const fallT = (h: number) => Math.sqrt((2 * Math.max(0, h)) / GRAV_DOWN);
/** How high a leap of T seconds back to its own height goes. */
const riseFor = (T: number) => Math.pow(T / (Math.sqrt(2 / GRAV_UP) + Math.sqrt(2 / GRAV_DOWN)), 2);
/** Air time of a leap that rises `rise` and comes down `dy` over where it began. */
export const airTime = (rise: number, dy = 0) => riseT(rise) + fallT(rise - dy);
/** Its height t seconds in. */
const arcY = (rise: number, t: number) => {
  const up = riseT(rise),
    q = t - up;
  return q < 0 ? rise - (GRAV_UP * q * q) / 2 : rise - (GRAV_DOWN * q * q) / 2;
};
/** 0..1 through a swing at share u of its time, and its rate: slower at the ends, but never still. */
const sweepAt = (u: number) => u - (SWING_K / TAU) * Math.sin(TAU * u);
const sweepV = (u: number) => 1 - SWING_K * Math.cos(TAU * u);

export function createChoreo(level: RunLevel): Choreo {
  let s: State = { t: 0, x: 0, y: 0, v: 0, acts: [], at: 0, off: 0, stumbled: -Infinity };
  let d: Drive = { nominal: 0, speed: 0, intensity: 0.5 };
  /** When `d` was true (the sim runs on from there at its speed). */
  let now = 0;
  let route: Route = { main: [], over: [], hooks: [], from: 0, to: 0 };
  let last: HeroPose = { x: 0, y: 0, vx: 0, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
  let ahead: Array<{ t: number; x: number; y: number; grounded: boolean }> = [];
  let run: State | null = null;
  /** A blow that found him in the air: he keeps his arc, and shows it. */
  let struck = { at: -Infinity, dir: -1 };
  let ranS = 0;

  function look(x0: number, x1: number): Route {
    const r: Route = { main: [], over: [], hooks: [], from: x0, to: x1 };
    for (const q of level.solids(x0, x1)) (q.main ? r.main : r.over).push(q);
    r.main.sort((a, b) => a.x0 - b.x0);
    r.over.sort((a, b) => a.x0 - b.x0);
    for (const f of level.features(x0, x1)) if (f.kind === 'hook') r.hooks.push({ x: f.x, y: f.y, h: f.h, swing: f.variant === 1 });
    return r;
  }
  /** The top he runs on at x (the one that starts there, at a seam), or the last one before it. */
  function ground(r: Route, x: number): Solid | undefined {
    let on: Solid | undefined;
    for (const q of r.main) {
      if (q.x0 > x + 1e-6) break;
      on = q;
    }
    return on ?? r.main[0];
  }
  const slop = () => clamp(d.slop ?? 0, 0, 1);

  /** One top runs on into the next: he goes over the seam without a thought. */
  const joined = (c: Solid, n: Solid) => n.x0 - c.x1 <= 0.12 && Math.abs(topAt(n, n.x0) - topAt(c, c.x1)) <= FLUSH;
  /** `over`: the near edge of what it takes him to. */
  type Way = { xt: number; over?: number; go(x: number, y: number, v: number): Act[]; move: Move };
  /** What he does at the end of the ground he is on, and where it starts. */
  function link(r: Route, on: Solid, v: number): Way | null {
    let i = r.main.indexOf(on),
      c = on;
    while (i + 1 < r.main.length) {
      const n = r.main[i + 1];
      if (!joined(c, n)) return { ...leave(r, c, n, v), over: n.x0 };
      c = n;
      i++;
    }
    return null;
  }
  function leave(r: Route, c: Solid, n: Solid, v: number): Way {
    const y0 = topAt(c, c.x1),
      y1 = topAt(n, n.x0),
      dy = y1 - y0,
      gap = n.x0 - c.x1;
    const w = clamp(d.intensity, 0, 1);
    // ---- his cord ----
    const hoist = r.hooks.find((h) => !h.swing && Math.abs(h.x - n.x0) < 2 && h.y > y1);
    // (from the ground he is on, however far off the wall stands)
    const edge = c.x1 - 0.12;
    if (hoist && dy > 1) return { xt: Math.min(edge, n.x0 - clamp(dy * 0.5, 1.4, 5)), move: 'jump', go: (x, y, v0) => haul(x, y, v0, n, hoist) };
    const over = r.hooks.find((h) => h.swing && h.x > c.x1 && h.x < n.x0);
    if (over) {
      const xg = c.x1 + 0.6;
      return { xt: xg - v * airTime(1.3, 1.2), move: 'jump', go: (x, y, v0) => swing(x, y, v0, Math.max(xg, x + 0.8), n, over) };
    }
    // ---- up a wall ----
    if (dy > CLIMB) return { xt: Math.min(edge, n.x0 - HALF - Math.max(0.6, v * 0.16)), move: 'jump', go: (x, y, v0) => climb(x, y, v0, n) };
    // ---- a leap ----
    const drop = gap < 0.2 && dy < -FLUSH;
    let rise = Math.max(dy, 0) + (drop ? 0.12 : dy > 0.3 ? 0.7 : 0.8 + 0.5 * w);
    const need = gap + LIP + 0.15;
    // (further than his legs carry him at this pace: higher first, then faster)
    while (rise < Math.max(dy, 0) + 2.1 && v * airTime(rise, dy) < need) rise += 0.15;
    const T = airTime(rise, dy);
    // From when he is over the far lip's height.
    const tc = dy > 0 ? riseT(rise) - riseT(rise - dy) : 0;
    const shut = level.ceilings(n.x0 + 0.1, n.x0 + 3).length > 0; // (through a hole: down before he turns)
    // (never past what holds him on the other side)
    const far = Math.min(n.x1 - 0.4, wallAt() - 0.1, shut && drop ? n.x0 + 2.1 : Infinity, dy > 0 ? n.x0 - HALF - 0.1 + v * (T - tc) : Infinity);
    const slack = v * T - need;
    // (off the edge or a stride before it, never from the middle of the roof)
    const early = drop ? 0.12 : 1;
    const x1 = clamp(Math.max(n.x0 + LIP + Math.max(0, slack) * 0.45, c.x1 - early + v * T), n.x0 + LIP, Math.max(n.x0 + LIP, far));
    return {
      xt: drop ? c.x1 - 0.12 : Math.min(x1 - v * T, c.x1 - 0.12),
      move: 'jump',
      go: (x, y, v0) => leap(x, y, v0, { x: Math.max(x1, Math.min(x + v0 * T * 0.8, far)), y: 0 }, n, rise, tc),
    };
  }
  /** What stands or hangs in his way on the top `n`, left to right. */
  const clutter = (n: Solid, x0: number, x1: number) =>
    level.solids(x0, x1).filter((o) => !o.main && o.x0 >= n.x0 && o.x1 <= n.x1 && o.bottom < topAt(n, o.x0) + BODY + 0.35 && Math.max(o.top, o.topR ?? o.top) > topAt(n, o.x0) + 0.12).sort((a, b) => a.x0 - b.x0);
  /** Where to come down near x: with a stride to spare before what stands there, or past it. */
  function spot(n: Solid, x: number) {
    for (const o of clutter(n, x - 1, x + 1.5)) {
      if (x <= o.x0 - RUN_UP || x >= o.x1 + 0.5) continue;
      x = o.x0 - RUN_UP >= n.x0 + LIP ? o.x0 - RUN_UP : Math.min(n.x1 - 0.3, o.x1 + 0.5);
    }
    return x;
  }
  function leap(x: number, y: number, v0: number, to: { x: number; y: number }, n: Solid, rise: number, tc: number): Act[] {
    to.x = spot(n, to.x);
    const y1 = topAt(n, to.x);
    // (a sloped or stepped take-off can leave him a little lower than the plan had it)
    const up = Math.max(rise, y1 - y + 0.3);
    const T = airTime(up, y1 - y);
    const sl = slop();
    if (sl > SLOP_ON && y1 - y > 0.9) {
      // Off the cue it falls short: he catches the lip and scrambles over it.
      const lip = n.x0 - HALF,
        T0 = Math.max(0.16, Math.min(0.3, (lip - x) / Math.max(4, v0)));
      return [
        { move: 'jump', path: 'line', T: T0, x0: x, y0: y, x1: lip, y1: y1 - 0.6, slop: 'flail' },
        { move: 'ledge', path: 'lip', T: 0.4, x0: lip, y0: y1 - 0.6, x1: n.x0 + LIP, y1, slop: 'scramble', v1: v0 * 0.6 },
      ];
    }
    const v = (to.x - x) / T;
    const flip = T > 0.52 && d.intensity > 0.45 && sl < SLOP_ON && hash(n.id, 5) < 0.15 + 0.4 * d.intensity;
    const arc: Act = { move: flip ? 'flip' : 'jump', path: 'arc', T, x0: x, y0: y, x1: to.x, y1, rise: up, spin: flip ? TAU : 0, v1: Math.min(v0 * 1.1, v), ...(sl > SLOP_ON ? { slop: 'flail' as const } : {}) };
    // (his body stays on this side of the lip until his feet are over it)
    if (tc > 0 && x + v * tc > n.x0 - HALF) Object.assign(arc, { xc: Math.max(x, n.x0 - HALF - 0.02), tc: Math.min(T * 0.9, tc) });
    return [arc, ...touch(to.x, y1, y + up - y1, v0, n)];
  }
  /** How he meets the ground after falling `h` from the top of a leap. */
  function touch(x: number, y: number, h: number, v: number, on: Solid): Act[] {
    const left = Math.max(0, Math.min(on.x1 - 0.3, wallAt() - 0.1, (clutter(on, x, x + 5).find((o) => o.x0 > x)?.x0 ?? Infinity) - 0.65) - x);
    if (slop() > SLOP_ON && h > SQUASH_H) return [{ move: 'land', path: 'ground', T: 0.26, x0: x, y0: y, x1: x + clamp(v * 0.13, 0, left), y1: y, slop: 'stumble', v1: v * 0.6 }];
    if (h > ROLL_H && left > 2) return [{ move: 'roll', path: 'ground', T: 0.34, x0: x, y0: y, x1: x + Math.min(v * 0.34, left), y1: y, spin: TAU }];
    if (h > SQUASH_H) return [{ move: 'land', path: 'ground', T: 0.1, x0: x, y0: y, x1: x + clamp(v * 0.09, 0, left), y1: y }];
    return [];
  }
  function haul(x: number, y: number, v: number, n: Solid, hook: { x: number; y: number }): Act[] {
    const top = topAt(n, n.x0),
      cord = { x: hook.x, y: hook.y };
    const xa = Math.min(x + Math.max(0.3, v * CORD_S), n.x0 - HALF - 0.1),
      ya = y + 0.45;
    const xb = n.x0 - HALF - 0.05,
      yb = top + 0.35;
    return [
      { move: 'jump', path: 'line', T: CORD_S, x0: x, y0: y, x1: xa, y1: ya, cord: { ...cord, throw: true } },
      { move: 'swing', path: 'zip', T: Math.max(0.2, Math.hypot(xb - xa, yb - ya) / HAUL_V), x0: xa, y0: ya, x1: xb, y1: yb, cord },
      { move: 'jump', path: 'vault', T: 0.18, x0: xb, y0: yb, x1: n.x0 + 0.9, y1: topAt(n, n.x0 + 0.9), rise: 0.15, v1: v },
    ];
  }
  function swing(x: number, y: number, v: number, xg: number, n: Solid, hook: { x: number; y: number; h: number }): Act[] {
    // He leaves the lip, the cord catches at the top of his jump, and he goes through under it and up the far side.
    const r = hook.h,
      a0 = -Math.asin(clamp((hook.x - xg) / r, 0.1, 0.95)),
      yg = hook.y - r * Math.cos(a0);
    const up = Math.max(0.15, yg - y);
    const T0 = riseT(up) || 0.2;
    const pace = Math.max(7, v * 1.08);
    const x1 = spot(n, clamp(Math.min(n.x0 + 1.4, wallAt() - 0.1), n.x0 + LIP, n.x1 - 0.4)),
      y1 = topAt(n, x1);
    const a1 = -a0 * 0.96,
      xr = hook.x + r * Math.sin(a1),
      yr = hook.y - r * Math.cos(a1);
    const T1 = (xr - xg) / pace;
    const rise = Math.max(0.4, y1 - yr + 0.35),
      T2 = airTime(rise, y1 - yr);
    const cord = { x: hook.x, y: hook.y };
    return [
      { move: 'jump', path: 'arc', T: T0, x0: x, y0: y, x1: xg, y1: yg, rise: up, cord: { ...cord, throw: true } },
      { move: 'swing', path: 'swing', T: T1, x0: xg, y0: yg, x1: xr, y1: yr, ax: hook.x, ay: hook.y, r, a0, a1, cord },
      { move: 'flip', path: 'arc', T: T2, x0: xr, y0: yr, x1, y1, rise, spin: slop() > SLOP_ON ? 0 : TAU, v1: v },
      ...touch(x1, y1, yr + rise - y1, v, n),
    ];
  }
  function climb(x: number, y: number, v: number, n: Solid): Act[] {
    const face = n.x0 - HALF,
      top = topAt(n, n.x0);
    const T0 = Math.max(0.16, (face - x) / Math.max(9, v * 1.2)),
      y1 = Math.min(y + 1.2, top - 0.7),
      y2 = top - 0.55;
    return [
      { move: 'jump', path: 'line', T: T0, x0: x, y0: y, x1: face, y1 },
      { move: 'wallrun', path: 'line', T: Math.max(0.08, (y2 - y1) / 8.5), x0: face, y0: y1, x1: face, y1: y2 },
      { move: 'ledge', path: 'lip', T: slop() > SLOP_ON ? 0.42 : 0.24, x0: face, y0: y2, x1: n.x0 + LIP, y1: top, v1: v * 0.8, ...(slop() > SLOP_ON ? { slop: 'scramble' as const } : {}) },
    ];
  }

  /** The next thing standing or hanging on his ground: over it, or under it. */
  function obstacle(r: Route, on: Solid, x: number): Way | null {
    for (const o of r.over) {
      if (o.x1 < x + 0.2 || o.x0 > x + 6) continue;
      const base = ground(r, o.x0);
      if (!base) continue;
      const y = topAt(base, clamp(o.x0, base.x0, base.x1)),
        h = Math.max(o.top, o.topR ?? o.top) - y;
      if (o.bottom >= y + BODY + 0.35 || h < 0.12 || (h > 1.4 && o.bottom < y + SLIDE_H - 0.02) || Math.abs(topAt(on, clamp(x, on.x0, on.x1)) - y) > 1.2) continue;
      if (x > o.x0 - 0.3) continue; // (on it already: he came down there)
      if (o.bottom > y + SLIDE_H - 0.02)
        return { xt: o.x0 - 0.5, over: o.x1, move: 'slide', go: (a, b, v) => [{ move: 'slide', path: 'ground', T: (o.x1 + 0.35 - a) / Math.max(5, v), x0: a, y0: b, x1: o.x1 + 0.35, y1: b }] };
      const x1 = o.x1 + 0.45;
      return { xt: o.x0 - 0.6, over: o.x1, move: 'vault', go: (a, b, v) => [{ move: 'vault', path: 'vault', T: (x1 - a) / Math.max(5, v), x0: a, y0: b, x1, y1: topAt(base, x1), rise: Math.max(h * 1.35, h + 0.25) }] };
    }
    return null;
  }

  /** Where an act has him t seconds in. */
  function at(a: Act, t: number, r: Route) {
    const u = clamp(t / a.T, 0, 1);
    let x = a.x0 + (a.x1 - a.x0) * u,
      y = a.y0 + (a.y1 - a.y0) * u,
      vy = (a.y1 - a.y0) / a.T;
    switch (a.path) {
      case 'arc': {
        const up = riseT(a.rise!);
        if (a.xc !== undefined && a.tc) x = t < a.tc ? a.x0 + ((a.xc - a.x0) * t) / a.tc : a.xc + ((a.x1 - a.xc) * (t - a.tc)) / Math.max(1e-3, a.T - a.tc);
        y = u >= 1 ? a.y1 : a.y0 + arcY(a.rise!, t);
        vy = t < up ? GRAV_UP * (up - t) : -GRAV_DOWN * (t - up);
        break;
      }
      case 'ground': {
        // (a stagger slows into itself)
        if (a.slop) x = a.x0 + (a.x1 - a.x0) * (1 - (1 - u) * (1 - u));
        const on = ground(r, x);
        y = on && x >= on.x0 - 0.05 && x <= on.x1 + 0.05 && Math.abs(topAt(on, x) - a.y0) < 1.5 ? topAt(on, x) : a.y0;
        vy = 0;
        break;
      }
      case 'vault': {
        const base = Math.max(a.y0, a.y1) - (a.y0 + (a.y1 - a.y0) * 0.5) + a.rise!;
        y += 4 * u * (1 - u) * base;
        vy += (4 * (1 - 2 * u) * base) / a.T;
        break;
      }
      case 'lip': {
        // Pull up first (his feet clear the lip), then over it.
        const k = 0.55,
          e = u < k ? 1 - (1 - u / k) * (1 - u / k) : 1;
        x = a.x0 + (a.x1 - a.x0) * (u < k ? 0 : ease((u - k) / (1 - k)));
        y = a.y0 + (a.y1 - a.y0) * e;
        break;
      }
      case 'swing': {
        const q = a.a0! + (a.a1! - a.a0!) * sweepAt(u),
          w = ((a.a1! - a.a0!) * sweepV(u)) / a.T;
        x = a.ax! + a.r! * Math.sin(q);
        y = a.ay! - a.r! * Math.cos(q);
        vy = a.r! * w * Math.sin(q);
        break;
      }
      case 'zip': {
        const q = 0.4 * u + 0.6 * u * u;
        x = a.x0 + (a.x1 - a.x0) * q;
        y = a.y0 + (a.y1 - a.y0) * q;
        vy *= 0.4 + 1.2 * u;
        break;
      }
    }
    return { x, y, vy };
  }

  /** The speed he runs at now. */
  function pace(q: State, on: Solid) {
    const gap = d.nominal + d.speed * (q.t - now) - q.x;
    let v = d.speed > 0.5 ? Math.max(0, d.speed + clamp(gap * 1.5, -0.35 * d.speed, 0.45 * d.speed + 1)) : clamp(gap * 3, 0, 5);
    // (the road stops while he is still on his way: he runs on up to it)
    if (d.halt && d.speed <= 0.5) v = clamp((d.halt.x - q.x) * 4, 0, 9);
    const up = slopeOf(on);
    if (up > 0.2) v *= 1 - 0.28 * Math.min(1, up); // (stairs)
    return v * clamp(d.plant ?? 1, 0, 1);
  }
  const wallAt = () => Math.min(d.halt ? d.halt.x : Infinity, d.cap ?? Infinity);

  /** Run the machine on by dt. */
  function advance(q: State, r: Route, dt: number) {
    q.t += dt;
    q.off *= Math.exp(-14 * dt);
    for (let guard = 0; dt > 1e-9 && guard < 12; guard++) {
      const a = q.acts[0];
      if (a) {
        const left = a.T - q.at;
        if (dt < left) {
          q.at += dt;
          const p = at(a, q.at, r);
          q.x = p.x;
          q.y = p.y;
          return;
        }
        dt -= left;
        const e = at(a, a.T, r);
        q.x = e.x;
        q.y = e.y;
        q.v = a.v1 ?? q.v;
        q.at = 0;
        q.acts = q.acts.slice(1);
        q.off = 0;
        continue;
      }
      const on = ground(r, q.x);
      if (!on) return;
      const wall = wallAt();
      let v = pace(q, on);
      if (wall < Infinity) v = Math.min(v, Math.sqrt(2 * BRAKE * Math.max(0, wall - q.x)));
      q.v += (v - q.v) * (1 - Math.exp(-RUN_K * dt));
      if (wall < Infinity) q.v = Math.min(q.v, Math.sqrt(2 * BRAKE * Math.max(0, wall - q.x)) + 0.3);
      let x = q.x + q.v * dt;
      if (wall < Infinity && q.x <= wall + 1e-6) x = Math.min(x, wall);
      // Off the cue he trips on open ground now and then.
      if (slop() > 0.5 && q.v > 3 && q.t - q.stumbled > STUMBLE_EVERY && clear(r, on, q.x, 3.5)) {
        q.stumbled = q.t;
        q.acts = [{ move: 'land', path: 'ground', T: 0.34, x0: q.x, y0: q.y, x1: q.x + q.v * 0.2, y1: q.y, slop: 'stumble', v1: q.v * 0.6 }];
        q.at = 0;
        continue;
      }
      let way = link(r, on, Math.max(4.5, q.v));
      const o = obstacle(r, on, q.x);
      if (o && (!way || o.xt < way.xt)) way = o;
      // (no leap that would carry him over what holds him: with a crate between them he waits on this side of it)
      if (way === o && o && o.over! >= wall) x = Math.min(x, Math.max(q.x, o.xt));
      if (way && way.xt < wall - 0.3 && (way.over ?? -Infinity) < wall && x >= way.xt && q.v > 0.6) {
        const gone = q.v > 0 ? clamp((way.xt - q.x) / q.v, 0, dt) : 0;
        q.x = Math.max(q.x, Math.min(way.xt, x));
        q.y = topAt(ground(r, q.x) ?? on, q.x);
        q.acts = way.go(q.x, q.y, Math.max(4.5, q.v));
        q.at = 0;
        dt -= gone;
        continue;
      }
      const to = ground(r, x) ?? on;
      const after = x > to.x1 ? r.main[r.main.indexOf(to) + 1] : undefined;
      if (x > to.x1 && !(after && joined(to, after))) {
        // The end of his ground. With no way on he waits there; stopped at one that has a way on (a heavy held him on
        // the lip) his legs start again, and the next step takes it.
        x = to.x1;
        if (!way) q.v = 0;
      }
      const y = topAt(to, x);
      // (a small step under his feet is eased, not jumped)
      if (to !== on) q.off = clamp(q.off + topAt(on, on.x1) - topAt(to, to.x0), -FLUSH, FLUSH);
      q.x = x;
      q.y = y + q.off;
      return;
    }
  }
  /** Nothing to jump, climb or vault within `len` u of x. */
  function clear(r: Route, on: Solid, x: number, len: number) {
    const way = link(r, on, Math.max(4.5, s.v)),
      o = obstacle(r, on, x);
    return !(way && way.xt < x + len) && !(o && o.xt < x + len) && wallAt() > x + len;
  }

  function pose(dt: number): HeroPose {
    const a = s.acts[0];
    const on = ground(route, s.x);
    let move: Move = 'run',
      moveT = 0,
      moveS = 0,
      vx = s.v,
      vy = 0,
      spin = 0,
      grounded = true;
    let cord: HeroPose['cord'], slopAt: HeroPose['slop'], next: HeroPose['next'];
    if (a) {
      const u = clamp(s.at / a.T, 0, 1),
        p = at(a, s.at, route),
        b = at(a, Math.max(0, s.at - 0.01), route),
        c = at(a, Math.min(a.T, s.at + 0.01), route);
      move = a.move;
      moveT = u;
      moveS = s.at;
      vx = (c.x - b.x) / Math.max(0.005, Math.min(a.T, s.at + 0.01) - Math.max(0, s.at - 0.01));
      vy = p.vy;
      grounded = a.path === 'ground';
      if (a.path === 'arc' && a.move === 'jump') {
        const up = riseT(a.rise!);
        if (s.at > up) {
          move = 'fall';
          moveS = s.at - up;
          moveT = clamp((s.at - up) / Math.max(0.05, a.T - up), 0, 1);
        } else moveT = clamp(s.at / Math.max(0.05, up), 0, 1);
      }
      if (a.spin) spin = a.spin * (a.path === 'ground' ? u : ease(clamp((u - 0.1) / 0.78, 0, 1)));
      if (a.path === 'swing') spin = -(a.a0! + (a.a1! - a.a0!) * sweepAt(u)) * 0.9;
      if (a.cord) cord = { x: a.cord.x, y: a.cord.y, k: a.cord.throw ? u : 1 };
      if (a.slop) slopAt = { kind: a.slop, k: a.path === 'ground' ? 1 - u : a.slop === 'flail' ? slop() : 1, ...(a.dir ? { dir: a.dir } : {}) };
      const after = s.acts[1];
      if (after) next = { move: after.move, inS: a.T - s.at };
    } else {
      vy = on ? slopeOf(on) * s.v : 0;
      moveS = ranS;
      moveT = (((s.x * 0.4) % 1) + 1) % 1;
      if (s.v > 10.5) move = 'sprint';
      const way = on && (link(route, on, Math.max(4.5, s.v)) ?? null),
        o = on && obstacle(route, on, s.x);
      const n = o && (!way || o.xt < way.xt) ? o : way;
      if (n && s.v > 1 && n.xt > s.x && n.xt < wallAt()) next = { move: n.move, inS: (n.xt - s.x) / s.v };
    }
    if ((!slopAt || slopAt.kind === 'flail') && s.t - struck.at < 0.3) slopAt = { kind: 'hurt', k: 1 - (s.t - struck.at) / 0.3, dir: struck.dir };
    const want = !grounded ? clamp(vy / 60, -0.25, 0.2) : move === 'land' ? -0.12 : clamp(vx / 45, 0, 0.26) + clamp(vy / 40, -0.1, 0.12);
    last = { x: s.x, y: s.y, vx, vy, move, moveT, moveS, grounded, lean: last.lean + (want - last.lean) * (1 - Math.exp(-10 * dt)), spin };
    if (next) last.next = next;
    if (cord) last.cord = cord;
    if (slopAt) last.slop = slopAt;
    return last;
  }
  const forget = () => {
    ahead = [];
    run = null;
  };
  /** The next act takes over from now. */
  function cut(acts: Act[]) {
    s.acts = acts;
    s.at = 0;
    s.off = 0;
    forget();
  }

  return {
    step(t, drive) {
      d = drive;
      now = t;
      const dt = Math.max(0, t - s.t);
      route = look(s.x - 4, s.x + LOOK);
      const was = s.acts[0];
      // (in short steps, so a slow frame runs the same line)
      for (let left = dt; left > 1e-9; left -= 1 / 60) advance(s, route, Math.min(left, 1 / 60));
      ranS = s.acts.length || was ? 0 : ranS + dt;
      forget();
      return pose(dt);
    },
    pose: () => last,
    predict(t) {
      if (t <= s.t) return { x: s.x, y: s.y, grounded: last.grounded };
      if (!run) {
        run = { ...s };
        ahead = [{ t: s.t, x: s.x, y: s.y, grounded: last.grounded }];
      }
      while (run.t < t && ahead.length < 120) {
        advance(run, route, 1 / 60);
        advance(run, route, 1 / 60);
        const a = run.acts[0];
        ahead.push({ t: run.t, x: run.x, y: run.y, grounded: !a || a.path === 'ground' });
      }
      const i = clamp(Math.ceil((t - s.t) * 30 - 1e-6), 1, ahead.length - 1);
      const a = ahead[i - 1],
        b = ahead[i];
      if (!b) return { x: s.x, y: s.y, grounded: last.grounded };
      const k = clamp((t - a.t) / Math.max(1e-6, b.t - a.t), 0, 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, grounded: k < 0.5 ? a.grounded : b.grounded };
    },
    landing() {
      const first = s.acts.findIndex((a) => a.path === 'ground');
      const a = s.acts[(first < 0 ? s.acts.length : first) - 1];
      return a ? { x: a.x1, y: a.y1 } : null;
    },
    attack(at_, x, _y, weight) {
      const T = at_ - s.t;
      if (weight < 2 || s.acts.length || slop() > SLOP_ON || T < 0.18 || T > 0.6) return;
      const on = ground(route, s.x);
      if (!on) return;
      // Into it: he comes down with the blow, and stands on it for a beat.
      const held = wallAt() < s.x + 0.5;
      const reach = held ? 0 : clamp(x - REACH * 0.8 - s.x, 0.55 * s.v * T, 1.35 * s.v * T);
      if (!held && !clear(route, on, s.x, reach + 1.4)) return;
      const y = topAt(ground(route, s.x + reach) ?? on, s.x + reach);
      const rise = Math.min(1.5, riseFor(T));
      if (level.ceilings(s.x - 0.3, s.x + reach + 0.3).some((c) => c.bottom < s.y + rise + 1.3)) return;
      cut([
        { move: 'jump', path: 'arc', T, x0: s.x, y0: s.y, x1: s.x + reach, y1: y, rise: Math.max(rise, y - s.y + 0.1), v1: s.v },
        { move: 'land', path: 'ground', T: 0.1 + 0.05 * weight, x0: s.x + reach, y0: y, x1: s.x + reach + 0.12, y1: y, v1: s.v * 0.7 },
      ]);
      // (its real air time, so his feet meet the ground with the blade)
      const a = s.acts[0];
      a.rise = Math.max(0.12, y - s.y + 0.1, solveRise(T, y - s.y));
    },
    knock(kind = 'clipped', dir = -1) {
      if (s.acts.length && s.acts[0].path !== 'ground') {
        struck = { at: s.t, dir };
        return;
      }
      const on = ground(route, s.x);
      if (!on) return;
      const hurt = kind === 'hurt';
      const x1 = clamp(s.x + dir * (hurt ? 0.6 : 1.3), Math.min(s.x, on.x0 + 0.3), Math.max(s.x, on.x1 - 0.3)),
        y1 = topAt(on, x1);
      const rise = Math.max(hurt ? 0.22 : 0.9, y1 - s.y + 0.1);
      const v = s.v;
      cut([
        { move: 'fall', path: 'arc', T: airTime(rise, y1 - s.y), x0: s.x, y0: s.y, x1, y1, rise, spin: hurt ? 0 : -TAU, slop: kind, dir },
        { move: 'land', path: 'ground', T: hurt ? 0.2 : 0.16, x0: x1, y0: y1, x1, y1, slop: kind, dir, v1: v * 0.5 },
      ]);
    },
    dodge(kind) {
      if (s.acts.length) return false;
      const on = ground(route, s.x);
      if (!on) return false;
      const v = Math.max(s.v, 0);
      const T = kind === 'hop' ? airTime(1.15) : 0.34;
      const held = wallAt() < s.x + 0.5;
      if (!held && !clear(route, on, s.x, v * T + 0.6)) return false;
      const x1 = held ? s.x : s.x + v * T,
        y1 = topAt(ground(route, x1) ?? on, x1);
      cut([
        kind === 'hop'
          ? { move: 'jump', path: 'arc', T: airTime(1.15, y1 - s.y), x0: s.x, y0: s.y, x1, y1, rise: 1.15, v1: v }
          : { move: 'roll', path: 'ground', T, x0: s.x, y0: s.y, x1, y1, spin: TAU, v1: v },
      ]);
      return true;
    },
    footing(x) {
      const land = this.landing();
      if (x < Math.max(s.x, land ? land.x + 0.3 : -Infinity)) return null;
      const r = look(Math.min(x - 14, s.x), x + 1);
      let on: Solid | undefined;
      for (const q of r.main) if (q.x0 <= x) on = q;
      if (!on) return null;
      const at = Math.min(x, on.x1 - 0.2);
      return at < s.x ? null : { x: at, y: topAt(on, at) };
    },
    replan() {
      route = look(s.x - 4, s.x + LOOK);
      forget();
    },
    reset(t, x, speed) {
      route = look(x - 14, x + LOOK);
      let on = ground(route, x);
      if (on && x > on.x1) {
        // (over a gap: he starts on its near side, or past it when that is nearer)
        const n = route.main.find((q) => q.x0 > x);
        if (n && n.x0 - x < x - on.x1) {
          on = n;
          x = n.x0 + 0.5;
        } else x = on.x1 - 0.4;
      }
      s = { t, x, y: on ? topAt(on, x) : 0, v: speed, acts: [], at: 0, off: 0, stumbled: t };
      struck = { at: -Infinity, dir: -1 };
      forget();
      last = { x: s.x, y: s.y, vx: speed, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
    },
  };
}

/** The rise that gives a leap `dy` up exactly T seconds in the air. */
function solveRise(T: number, dy: number) {
  let a = Math.max(0, dy),
    b = a + 4;
  for (let i = 0; i < 24; i++) {
    const m = (a + b) / 2;
    if (airTime(m, dy) < T) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
