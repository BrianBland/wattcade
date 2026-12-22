// The speedrun choreographer (owner: Run). A pure, deterministic controller that keeps ~1.4 s of planned motion
// ahead of the clock and picks moves like a speedrunner reading the level: it scores every jump, wall-run,
// chain swing, drop, slide and vault it can land, prefers the high line, hates flat runs in work blocks and
// lines its arcs up with the foes ahead. Every air move is one ballistic arc under GRAV; dives, double jumps
// and dashes are impulses. Ground runs are elastic: their speed tracks the rider (sim velocity) so the hero
// stays near the sim's own position, and only the take-off speed is fixed when a jump is planned.
import type { HeroPose, Move, SlopKind, Solid } from './types';
import type { RunLevel } from './level';
import { TIER } from './level';
import { arcAt, inside, launchVy, slopeOf, sweep, topAt, type Hit } from './physics';
import {
  BODY,
  DOUBLE_V,
  GRAV,
  HALF,
  HORIZON,
  JUMP_V,
  JUMP_VX_MAX,
  JUMP_VX_MIN,
  MAX_RUN_EASY,
  MAX_RUN_WORK,
  REACH,
  SLIDE_H,
  WALL_G,
  WALL_V,
  LIFT,
} from './tune';

const TAU = Math.PI * 2;
/** How far back (u) an attack may still reach for a victim he has run past (further back, the victim comes to him). */
const BACK_INTERCEPT = 0.5;
/** Striking range the route aims to arrive in, behind a foe (u). */
const ENGAGE_AT = 1.3;
/** Air time (s) past which a move starts to cost, and past which it is out (only chains hang longer): every airborne
 *  beat comes down onto something within about 0.6 s. */
const AIR_SOFT = 0.42,
  AIR_HARD = 0.62;
/** Least ground time (s) between a landing and the next take-off (v5b). */
const TOUCH_S = 0.07;
/** Within this far (u) of what stands in the road he stops looking for moves and runs up to it. */
const RUN_UP = 6;
/** A lower street ends this far (u) before the deck over it. */
const UNDER = 0.8;
/** Score cost per second of air on every jump (× 1.6 in recovery, × 1 in work). */
const AIR_COST = 2.6;
/** A wall-run crests the lip this fast (u/s): enough to pop onto the top, not to sail over it. */
const POP_VY = 4.6 * LIFT;
/** v8: his cord's throw, and its snap back (s). */
const CORD_S = 0.16;
/** Chain swings: the pendulum's gravity (× GRAV: a quick sweep, not a lazy hang), the longest release flight (s). */
export const SWING_G = 2.3 / LIFT,
  SWING_REL = 0.62;
/** A foe's landed blow (v6): the knock-back hop (u/s back and up: ~0.9 u back, ~0.15 u up) and the stagger after it. */
const HURT_VX = 5;
const HURT_VY = 4 * LIFT;
const HURT_STAGGER = 0.2;
/** Option C: past this much slop the flourishes stop and the blunders start. */
const SLOP_ON = 0.3;
/** A trip on open ground costs this long (s), and he trips at most this often (s between). */
const STUMBLE_S = 0.3,
  STUMBLE_EVERY = 3;
/** A jump that falls short of a lip, at most this often (s between): the blunders punctuate, they don't take over. */
const SHORT_EVERY = 2.8;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const fr = (n: number) => n - Math.floor(n);
const hash = (a: number, b = 0) => fr(Math.sin(a * 91.17 + b * 47.3 + 3.1) * 43758.5453);
const ease = (u: number) => {
  const q = clamp(u, 0, 1);
  return q * q * (3 - 2 * q);
};

/** Which surface of a touching chain holds x. */
const surfIn = (chain: readonly Solid[], x: number) =>
  chain.find((c) => x >= c.x0 - 1e-6 && x <= c.x1 + 1e-6) ?? (x < chain[0].x0 ? chain[0] : chain[chain.length - 1]);

type Kind = 'ground' | 'air' | 'wall' | 'ledge' | 'swing' | 'zip';
export type Seg = {
  move: Move;
  kind: Kind;
  /** Planned seconds (elastic runs: an estimate, they end when x reaches xEnd). */
  dur: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  g: number;
  surf?: Solid;
  /** Touching surfaces a ground move flows across (starts with surf). */
  chain?: readonly Solid[];
  /** Elastic ground run: ends at this x (Infinity until decided). */
  xEnd?: number;
  elastic?: boolean;
  /** Ledge mantle / hand-plant vault target, and the height a vault's hip clears. */
  x1?: number;
  y1?: number;
  peak?: number;
  /** Hand-plant vault: x the hips must pass before the drop starts. */
  xc?: number;
  /** Swing: anchor, feet radius and θ samples every `sdt` seconds. Zip (v8: his cord hauls him in): anchor, x1/y1 where
   *  it lets go, vx/vy the pace there, `v0` the pace it starts at. */
  v0?: number;
  ax?: number;
  ay?: number;
  r?: number;
  th?: number[];
  sdt?: number;
  /** v8: he swings on his own cord, not a chain. */
  cord?: boolean;
  /** v8: thrown clear by his cord: no attack bends it short of the far side. */
  sure?: boolean;
  spin0: number;
  spin1: number;
  /** Spin window inside the segment, as fractions. */
  sa?: number;
  sb?: number;
  /** Strike this move was bent for (intercepts). */
  strike?: number;
  /** Option C: an off-cue blunder this move shows (the pose carries it as `HeroPose.slop`). */
  slop?: SlopKind;
  /** A landed blow's direction (`HeroPose.slop.dir`). */
  slopDir?: number;
};

export type Foe = { x: number; y: number };
export type Drive = {
  /** Where the sim says the hero is (u), and its speed (u/s). */
  nominal: number;
  speed: number;
  /** 0 = recovery (light, smooth), 1 = hardest work (wild). */
  intensity: number;
  foes?: readonly Foe[];
  /** 0..1 share of the run speed kept right now (heavy contacts plant the stance). */
  plant?: number;
  /** The feet may not pass this x on a ground run (a breakable about to take the blade stands there; he checks his
   *  run short of it instead of sprinting past and swinging back at the air). */
  cap?: number;
  /** Option C, 0..1: how far off the cue the rider has been (ramped in by the director; 0 inside the settle grace).
   *  The speedrun degrades with it: no flips, wall pops or swings, mistimed take-offs, jumps that fall short of a lip
   *  and scramble up its face, heavy landings, trips on open ground and a flailing air. */
  slop?: number;
  /** v8: something stands in the road (a heavy). No move is planned past `x`; he runs up to it on the clear deck that
   *  starts at `x0`, `y` high, and stands there until it is lifted. */
  halt?: Halt;
};
export type Halt = { x: number; x0: number; y: number };

export interface Choreo {
  /** Advance to render time t and return the pose. */
  step(t: number, d: Drive): HeroPose;
  pose(): HeroPose;
  /** Predicted feet position at time t ≥ now (follows the plan; elastic runs at their current speed). */
  predict(t: number): { x: number; y: number; grounded: boolean };
  /** The next ground contact after now, if planned. */
  landing(): { x: number; y: number; t: number } | null;
  /** Bend the plan so the blade meets a victim at (x, y) at time `at`. Returns the move used, or null. */
  attack(id: number, at: number, x: number, y: number, weight: number): Move | null;
  /** Thrown back: by a prop or a gate (a backflip), or `hurt` by a foe's landed blow (a short knock-back hop of about
   *  a tile and a stagger, no flip, so he reads as struck, never as vaulting the attacker). */
  knock(kind?: 'clipped' | 'hurt', dir?: number): void;
  /** Clear a boss's slam from a run, a dash or a slide: a hop over a ground wave (peaking ~0.27 s on) or a low
   *  forward roll (a slide already is one). Returns false when he is airborne or mid-move, or the hop has nowhere
   *  to land. */
  dodge(kind: 'hop' | 'roll'): boolean;
  /** The last planned footing before x (where the plan can still be changed without a break), or null. */
  footing(x: number): { x: number; y: number } | null;
  /** Drop the plan past that footing and look its ground up again (the level ahead was cut open). */
  replan(x: number): void;
  /** Start over at x (cold start or seek). */
  reset(t: number, x: number, speed: number): void;
  /** For tests: the planned segments from now. */
  readonly plan: readonly Seg[];
  readonly t: number;
}

type Cand = { score: number; build: () => Seg[]; tag: string };

/** Gravity-consistent arc segments for one jump, with optional flip and double jump. */
function jumpSegs(
  x: number,
  y: number,
  vx: number,
  vy: number,
  T: number,
  flips: number,
  dbl?: { at: number; vy: number; T2: number; flips: number },
): Seg[] {
  const out: Seg[] = [];
  const air = (move: Move, t0: number, t1: number, ox: number, oy: number, ovy: number, s0 = 0, s1 = 0, sa?: number, sb?: number): Seg => {
    const p = arcAt(ox, oy, vx, ovy, GRAV, t0);
    return { move, kind: 'air', dur: t1 - t0, x0: p.x, y0: p.y, vx, vy: p.vy, g: GRAV, spin0: s0, spin1: s1, sa, sb };
  };
  if (!dbl) {
    const apex = vy / GRAV;
    if (flips > 0 && T > 0.36) {
      const f0 = clamp(Math.min(apex * 0.6, T * 0.3), 0.06, T - 0.3),
        f1 = clamp(Math.max(f0 + 0.28 * flips, T * 0.82), f0 + 0.24, T - 0.04);
      out.push(air('jump', 0, f0, x, y, vy));
      out.push(air('flip', f0, f1, x, y, vy, 0, TAU * flips));
      out.push(air('fall', f1, T, x, y, vy));
    } else {
      const a = clamp(apex, 0.05, T - 0.05);
      out.push(air('jump', 0, a, x, y, vy));
      out.push(air('fall', a, T, x, y, vy));
    }
    return out;
  }
  out.push(air('jump', 0, dbl.at, x, y, vy));
  const p = arcAt(x, y, vx, vy, GRAV, dbl.at);
  const T2 = dbl.T2;
  const fd = Math.min(T2 - 0.05, dbl.flips ? Math.max(0.3, T2 * 0.55) : Math.min(0.22, T2 * 0.5));
  out.push(air('double', 0, fd, p.x, p.y, dbl.vy, 0, TAU * dbl.flips));
  out.push(air('fall', fd, T2, p.x, p.y, dbl.vy));
  return out;
}

/** Ground move on a surface (fixed duration) or elastic run. */
const groundSeg = (
  move: Move,
  surf: Solid,
  x: number,
  vx: number,
  dur: number,
  spin1 = 0,
  elastic = false,
  xEnd?: number,
  chain?: readonly Solid[],
): Seg => ({
  move,
  kind: 'ground',
  dur,
  chain: chain ?? [surf],
  x0: x,
  y0: topAt(surf, x),
  vx,
  vy: 0,
  g: 0,
  surf,
  spin0: 0,
  spin1,
  elastic,
  xEnd,
});

export function createChoreo(level: RunLevel, debug?: (msg: string) => void): Choreo {
  let segs: Seg[] = [];
  let t0 = 0; // start time of segs[0]
  let now = 0;
  // Live state of an elastic run (segs[0] when it is one).
  let gx = 0,
    gv = 0;
  let last: HeroPose = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    move: 'run',
    moveT: 0,
    moveS: 0,
    grounded: true,
    lean: 0,
    spin: 0,
  };
  let drive: Drive = { nominal: 0, speed: 0, intensity: 0.5 };
  /** Recent decisions (move tags) for anti-repeat. */
  const history: string[] = [];
  let groundS = 0; // seconds on the ground since the last air move
  /** When the last off-cue trip was planned (render s). */
  let tripAt = -Infinity,
    shortAt = -Infinity;
  let stuckS = 0;
  let decisions = 0;
  let lean = 0,
    leanTarget = 0;
  const roped = (q?: Seg) => q?.kind === 'zip' || !!q?.cord;
  /** Where his cord last let go, and when. */
  let cordOff = { x: 0, y: 0, at: -Infinity };

  /** What a move can run into: the level, and a tower's floors over his head. */
  const solidsNear = (x0: number, x1: number) => {
    const over = level.ceilings(x0, x1);
    return over.length ? level.solids(x0, x1).concat(over) : level.solids(x0, x1);
  };

  // ---------- evaluation ----------
  function evalSeg(s: Seg, tau: number, live: boolean) {
    const u = s.dur > 0 ? clamp(tau / s.dur, 0, 1) : 1;
    let x: number, y: number, vx: number, vy: number, spin: number;
    switch (s.kind) {
      case 'ground': {
        x = live && s.elastic ? gx : s.x0 + s.vx * tau;
        if (s.xEnd !== undefined && Number.isFinite(s.xEnd)) x = Math.min(x, s.xEnd);
        const ch = s.chain ?? [s.surf!];
        x = clamp(x, ch[0].x0, ch[ch.length - 1].x1);
        const sf = surfIn(ch, x);
        y = topAt(sf, x);
        vx = live && s.elastic ? gv : s.vx;
        vy = slopeOf(sf) * vx;
        break;
      }
      case 'air':
      case 'wall': {
        const p = arcAt(s.x0, s.y0, s.kind === 'wall' ? 0 : s.vx, s.vy, s.g, tau);
        x = p.x;
        y = p.y;
        vx = s.kind === 'wall' ? 0 : s.vx;
        vy = p.vy;
        break;
      }
      case 'ledge': {
        if (s.peak !== undefined) {
          // Hand-plant vault: spring up off the hand, carry over the block, drop to the far side.
          const k = 0.35;
          const up = u < k ? 1 - (1 - u / k) * (1 - u / k) : 1;
          const over = u < k ? 0 : (u - k) / (1 - k);
          x = s.x0 + (s.x1! - s.x0) * over;
          const fc = s.xc !== undefined ? clamp((s.xc - s.x0) / Math.max(0.05, s.x1! - s.x0), 0, 0.95) : 0;
          const drop = over <= fc ? 0 : Math.pow((over - fc) / (1 - fc), 2);
          y = s.y0 + (s.peak - s.y0) * up + (s.y1! - s.peak) * drop;
          vx = (s.x1! - s.x0) / Math.max(0.05, s.dur);
          vy = 0;
          break;
        }
        // Pull up first (feet clear the lip), then swing over it.
        const k = 0.55;
        const up = u < k ? 1 - (1 - u / k) * (1 - u / k) : 1;
        const over = u < k ? 0 : ease((u - k) / (1 - k));
        x = s.x0 + (s.x1! - s.x0) * over;
        y = s.y0 + (s.y1! + 0.06 - s.y0) * up - 0.06 * over;
        vx = (s.x1! - s.x0) / Math.max(0.05, s.dur);
        vy = (s.y1! - s.y0) / Math.max(0.05, s.dur);
        break;
      }
      case 'swing': {
        const th = s.th!,
          k = tau / s.sdt!,
          i = clamp(Math.floor(k), 0, th.length - 2),
          q = clamp(k - i, 0, 1);
        const a = th[i] + (th[i + 1] - th[i]) * q;
        const w = (th[i + 1] - th[i]) / s.sdt!;
        x = s.ax! + s.r! * Math.sin(a);
        y = s.ay! - s.r! * Math.cos(a);
        vx = s.r! * w * Math.cos(a);
        vy = s.r! * w * Math.sin(a);
        return { x, y, vx, vy, spin: -a * 0.9, u };
      }
      case 'zip': {
        // Reeled in along the taut cord, faster and faster.
        const L = Math.hypot(s.x1! - s.x0, s.y1! - s.y0),
          v1 = (2 * L) / s.dur - s.v0!;
        const q = clamp((s.v0! * tau + (((v1 - s.v0!) / s.dur) * tau * tau) / 2) / L, 0, 1),
          v = (s.v0! + ((v1 - s.v0!) * tau) / s.dur) / L;
        x = s.x0 + (s.x1! - s.x0) * q;
        y = s.y0 + (s.y1! - s.y0) * q;
        vx = (s.x1! - s.x0) * v;
        vy = (s.y1! - s.y0) * v;
        break;
      }
    }
    if (s.sa !== undefined) {
      const w = clamp((u - s.sa) / Math.max(1e-3, s.sb! - s.sa), 0, 1);
      spin = s.spin0 + (s.spin1 - s.spin0) * ease(w);
    } else spin = s.spin0 + (s.spin1 - s.spin0) * (s.kind === 'ground' ? u : ease(u));
    return { x, y, vx, vy, spin, u };
  }
  function endOf(s: Seg) {
    if (s.kind === 'ground' && s.elastic && s.xEnd !== undefined && Number.isFinite(s.xEnd)) {
      const x = s.xEnd;
      return { x, y: topAt(surfIn(s.chain ?? [s.surf!], x), x), vx: s.vx, vy: 0, spin: s.spin1 };
    }
    const e = evalSeg(s, s.dur, false);
    return { x: e.x, y: e.y, vx: e.vx, vy: e.vy, spin: s.spin1 };
  }

  // ---------- planning helpers ----------
  const intensity = () => clamp(drive.intensity, 0, 1);
  /** Take-off speed: the rider's, nudged to close any gap to the sim's own position. */
  const planSpeed = () => clamp(drive.speed * (1.04 - 0.1 * slop()) + clamp((drive.nominal - last.x) * 0.3, -3, 3), JUMP_VX_MIN, JUMP_VX_MAX);
  const slop = () => clamp(drive.slop ?? 0, 0, 1);
  const maxRun = () => MAX_RUN_EASY + (MAX_RUN_WORK - MAX_RUN_EASY) * intensity();

  /** Continuous ground ahead of x on s: the surfaces it flows onto and where the run must stop. */
  function groundAhead(s: Solid, x: number) {
    const near = solidsNear(x - 1, x + 18);
    let cur = s,
      edge = s.x1 - HALF;
    const chain: Solid[] = [s];
    let blocker: { solid: Solid; kind: 'wall' | 'slide' | 'vault' } | null = null;
    for (let guard = 0; guard < 4; guard++) {
      // Obstacles standing on the current surface.
      for (const o of near) {
        if (o === cur || chain.includes(o) || o.x0 < Math.max(x, cur.x0) - 0.01 || o.x0 > cur.x1 + 0.05) continue;
        const base = topAt(cur, o.x0);
        if (o.bottom >= base + BODY || topAt(o, o.x0) <= base + 0.12) continue;
        const kind = o.bottom > base + SLIDE_H ? 'slide' : o.top - base <= 1.25 ? 'vault' : 'wall';
        if (o.x0 - HALF < edge) {
          edge = o.x0 - HALF;
          blocker = { solid: o, kind };
        }
      }
      if (blocker) break;
      // Flow onto a touching surface at the same height.
      const yEnd = topAt(cur, cur.x1);
      const next = near.find((n) => n !== cur && Math.abs(n.x0 - cur.x1) < 0.08 && Math.abs(topAt(n, n.x0) - yEnd) < 0.3);
      if (!next) break;
      chain.push(next);
      cur = next;
      edge = next.x1 - HALF;
    }
    // Something stands in the road: the open ground ends in front of it.
    const h = drive.halt;
    if (h && x <= h.x + 1e-6) {
      // (a street that runs on under its deck ends before the deck: he climbs onto it there)
      const to = Math.abs(topAt(surfAt(chain, h.x), h.x) - h.y) < 0.1 ? h.x : x < h.x0 - UNDER ? h.x0 - UNDER : Infinity;
      if (edge > to) {
        edge = to;
        if (blocker && blocker.solid.x0 > to) blocker = null;
      }
    }
    return { chain, edge, last: cur, blocker };
  }

  /** Which surface of a ground chain contains x. */
  const surfAt = (chain: readonly Solid[], x: number) => chain.find((c) => x >= c.x0 - 1e-6 && x <= c.x1 + 1e-6) ?? chain[chain.length - 1];

  /** Landing follow-up: squash, roll or straight into the run. */
  function landing(hit: Hit, vxIn: number, vyIn: number): Seg[] {
    const surf = hit.solid;
    const roomLeft = Math.min(surf.x1 - HALF, groundAhead(surf, hit.x).edge) - hit.x;
    const sl = slop();
    if (sl > SLOP_ON && vyIn < -9.5 && hash(hit.x * 1.7, decisions) < 0.6) {
      // Off cue: no roll, he lands heavy and staggers (knees buckle, the run checks).
      const dur = 0.12 + 0.1 * sl;
      const seg = groundSeg('land', surf, hit.x, Math.min(vxIn * 0.65, Math.max(0, roomLeft) / dur), dur);
      seg.slop = 'stumble';
      return [seg];
    }
    if (vyIn < -12.5 && roomLeft > 2.2) {
      const dur = 0.34;
      const vx = Math.min(vxIn, roomLeft / dur) * 0.95;
      return [groundSeg('roll', surf, hit.x, vx, dur, TAU)];
    }
    if (vyIn < -7) return [groundSeg('land', surf, hit.x, Math.min(vxIn * 0.85, Math.max(0, roomLeft) / 0.09), 0.09)];
    return [];
  }
  /** After a ground seg list, append the open (undecided) elastic run. */
  function openRun(surf: Solid, x: number, vx: number, chain?: readonly Solid[]): Seg {
    // (a slide or a roll may have carried him over a flush seam: he runs on from the surface he is on, never back at
    // the seam)
    const on = chain ? surfAt(chain, x) : surf;
    return groundSeg('run', on, clamp(x, on.x0, on.x1), vx, 0, 0, true, Infinity, chain && chain.slice(chain.indexOf(on)));
  }
  function finishOn(segsOut: Seg[], hit: Hit, vx: number, vy: number) {
    const l = landing(hit, vx, vy);
    segsOut.push(...l);
    const e = l.length ? endOf(l[l.length - 1]) : { x: hit.x, vx };
    segsOut.push(openRun(hit.solid, e.x, e.vx));
    return segsOut;
  }

  /** Flips for an arc of T seconds at this intensity (deterministic variety). */
  function flipsFor(T: number, seed: number) {
    const w = intensity();
    if (T < 0.42 || w < 0.25 || slop() > SLOP_ON) return 0;
    const r = hash(seed, decisions);
    if (T > 0.95 && w > 0.7 && r < 0.35) return 2;
    return r < 0.25 + 0.6 * w ? 1 : 0;
  }

  /** Every way off the current ground, scored. */
  function candidates(run: Seg): Cand[] {
    const S = run.surf!;
    const xa = run.x0;
    const va = planSpeed();
    const w = intensity();
    const sl = slop();
    const out: Cand[] = [];
    const ga = groundAhead(S, xa);
    const edge = ga.edge;
    const yAt = (x: number) => topAt(surfAt(ga.chain, x), x);
    const ref = Math.min(...ga.chain.map((c) => c.top));
    const near = solidsNear(xa - 1, xa + 20);
    const foes = drive.foes ?? [];
    const recent = (tag: string) => (history[history.length - 1] === tag ? 0.55 : 0) + (history[history.length - 2] === tag ? 0.25 : 0);
    const before = groundBefore(run);
    // A run while ahead of the sim is slower (the elastic run lets it catch up), so it lasts longer.
    const runV = Math.max(1, (drive.speed || va) + Math.min(0, drive.nominal - xa) * 0.8 * w * w);
    const runPenalty = (xt: number) => {
      const s = before + Math.max(0, xt - xa) / runV;
      return Math.max(0, s - maxRun()) * (2 + 7 * w);
    };
    const foeBonus = (lx: number, ly: number) => {
      let b = 0;
      for (const f of foes) if (lx > f.x - 2.4 && lx < f.x - 0.3 && Math.abs(ly - f.y) < 0.6) b = Math.max(b, 0.9 * w + 0.2);
      return b;
    };
    // Fights happen where the foes are: the next few foes ahead pull the route onto their tier (or onto an arc that
    // comes down on them) by the time the hero reaches striking range, instead of sailing over the pack.
    const zone = foes
      .filter((f) => f.x - ENGAGE_AT > xa + 0.3 && f.x < xa + 22)
      .sort((a, b) => a.x - b.x)
      .slice(0, 3);
    const engage = (xt: number, lx: number, ly: number, arc?: (x: number) => number) => {
      let sc = 0;
      for (const f of zone) {
        const zx = f.x - ENGAGE_AT;
        if (zx > lx + 6) continue;
        const y = zx < xt ? yAt(clamp(zx, xa, edge)) : zx <= lx && arc ? arc(zx) : ly;
        const d = y - (f.y + 0.1);
        // above the foe a little is fine (a drop attack), below it is an uppercut at most
        const miss = d > 0 ? Math.max(0, d - 1.0) : Math.max(0, -d - 0.6);
        sc += miss <= 0 ? 0.5 : -Math.min(2.6, miss * 0.9);
      }
      return sc;
    };
    /** Dead air: long hangs and high arcs over nothing cost (more in recovery, where the run should flow). */
    const hang = (air: number, apex: number, base: number) =>
      Math.max(0, air - AIR_SOFT + 0.12 * (1 - w)) * (4 + 4 * (1 - w)) + Math.max(0, apex - base - 1.8 * LIFT) * 1.4 + (air > AIR_HARD ? 5 : 0);
    // Work takes the high line; recovery hugs the ground: a climb there costs (it is air, then more air to come
    // back down).
    const heightScore = (ly: number, y0: number) => {
      const d = (ly - y0) / TIER;
      return (d > 0 ? d * (1.05 * w - 0.4) : d * 0.22) + ((ly - ref) / TIER) * 0.05;
    };
    const takeoffs: number[] = [];
    // (a foot down before the next take-off: a touch-and-go off a short top read as one long drift)
    const plant0 = xa + Math.max(0.02, TOUCH_S * va);
    for (const back of [0, 0.7, 1.6, 2.8, 4.2]) {
      const xt = edge - back;
      if (xt >= plant0) takeoffs.push(xt);
    }
    if (!takeoffs.length) takeoffs.push(edge > xa ? Math.max(xa + 0.05, edge) : xa);

    // 1) Jumps (single or double, with flips) onto any surface ahead, including hops along this ground.
    for (const T of near) {
      if (T.x1 < xa + 1.0 || T.x0 > xa + 17) continue;
      const tTop = Math.max(T.top, T.topR ?? T.top);
      const y0r = yAt(Math.min(edge, Math.max(xa, T.x0)));
      if (tTop - y0r > 4.2 || tTop - y0r < -4.5 * TIER) continue;
      const same = ga.chain.includes(T);
      const lxs: number[] = [];
      for (const f of [0.55, 1.4, 2.6, 4]) {
        const lx = T.x0 + f;
        if (lx < T.x1 - 0.4) lxs.push(lx);
      }
      if (T.x1 - T.x0 < 1.3) lxs.push((T.x0 + T.x1) / 2);
      for (const xt of same ? [Math.min(edge, xa + 0.3 + 0.6 * hash(T.id, decisions)), Math.min(edge, xa + 2.2)] : takeoffs) {
        const y0 = yAt(xt);
        const rel = T.x0 < xt + 2 ? [xt + 2.4, xt + 3.4, xt + 4.6] : [];
        for (const lx0 of same ? [xt + 2.6, xt + 3.6, xt + 4.6] : lxs.concat(rel)) {
          const lx = lx0;
          if (lx < xt + 0.9 || lx > T.x1 - 0.3 || lx < T.x0 + 0.3) continue;
          if (same && lx > edge) continue;
          const ly = topAt(T, lx);
          const dx = lx - xt,
            dy = ly - y0;
          // Long leaps (chasms, tier changes) go fast and flat-out: a quick arc, not a drift at run speed.
          // In recovery every hop is brisk too (time in the air is what reads as floaty, not height).
          const speeds =
            dx > 4.5
              ? [Math.min(JUMP_VX_MAX, va * 1.35), Math.min(JUMP_VX_MAX, va * 1.15), va]
              : w < 0.5
                ? [Math.min(JUMP_VX_MAX, va * 1.2), va, Math.max(JUMP_VX_MIN, va * 0.85)]
                : [va, Math.min(JUMP_VX_MAX, va * 1.2), Math.max(JUMP_VX_MIN, va * 0.85)];
          for (const vx of speeds) {
            const vy = launchVy(dx, dy, vx, GRAV);
            const T1 = dx / vx;
            let plan: Seg[] | null = null;
            let tag = 'jump',
              air = T1,
              flips = 0;
            if (vy >= 2.6 * LIFT && vy <= JUMP_V) {
              const skip = same ? undefined : ga.chain;
              let jv = vy;
              let hit = sweep(near, xt, y0 + 0.001, vx, jv, GRAV, T1 + 0.05, BODY, 1e-4, skip);
              if (hit && hit.type === 'face') {
                // Clipped a lip: jump just hard enough to clear it, then see where that lands.
                const tf = hit.t;
                const need = (topAt(hit.solid, hit.solid.x0) + 0.06 - y0 + (GRAV * tf * tf) / 2) / tf;
                if (need > JUMP_V) continue;
                jv = Math.max(vy, need);
                hit = sweep(near, xt, y0 + 0.001, vx, jv, GRAV, 2, BODY, 1e-4, skip);
                if (!hit || hit.type !== 'top' || hit.solid !== T) continue;
              } else if (!hit || hit.type !== 'top' || hit.solid !== T || Math.abs(hit.x - lx) > 0.25) continue;
              flips = flipsFor(hit.t, T.id + lx);
              plan = jumpSegs(xt, y0, vx, jv, hit.t, flips);
              const vyl = jv - GRAV * hit.t;
              air = hit.t;
              plan.push(...finishOn([], hit, vx, vyl));
              tag = same ? 'hop' : flips ? 'flip' : dy < -1 ? 'drop' : 'jump';
            } else if (vy > JUMP_V && dy < 4.2) {
              // Double jump: full first jump, second impulse near its apex.
              const at = (JUMP_V / GRAV) * 0.82;
              const p = arcAt(xt, y0, vx, JUMP_V, GRAV, at);
              const T2 = (lx - p.x) / vx;
              if (T2 < 0.2) continue;
              const vy2 = launchVy(lx - p.x, ly - p.y, vx, GRAV);
              if (vy2 < 2.3 * LIFT || vy2 > DOUBLE_V) continue;
              const h1 = sweep(near, xt, y0 + 0.001, vx, JUMP_V, GRAV, at);
              if (h1) continue;
              const hit = sweep(near, p.x, p.y, vx, vy2, GRAV, T2 + 0.05);
              if (!hit || hit.type !== 'top' || hit.solid !== T || Math.abs(hit.x - lx) > 0.25) continue;
              flips = sl <= SLOP_ON && (w > 0.3 || hash(T.id, 7) < 0.4) ? 1 : 0;
              plan = jumpSegs(xt, y0, vx, JUMP_V, at, 0, { at, vy: vy2, T2: hit.t, flips });
              plan.push(...finishOn([], hit, vx, vy2 - GRAV * hit.t));
              air = at + hit.t;
              tag = 'double';
            } else continue;
            const built = plan;
            // Off cue the air is all elbows: every arc flails (the rig wobbles him off balance).
            if (sl > SLOP_ON) for (const q of built) if (q.kind === 'air') q.slop = 'flail';
            const style = Math.min(air, AIR_SOFT) * (0.15 + 0.7 * w) + (flips ? 0.25 + 0.35 * w : 0) + (tag === 'double' ? 0.1 * w : 0);
            const calm = (1 - w) * (Math.max(0, air - 0.45) * 1.6 + Math.abs(dy) * 0.14 + flips * 0.6 + (tag === 'double' ? 0.7 : 0));
            const v1 = tag === 'double' ? JUMP_V : vy;
            const dbAt = (JUMP_V / GRAV) * 0.82;
            const arc =
              tag === 'double'
                ? (x: number) => {
                    const tau = (x - xt) / vx;
                    if (tau < dbAt) return y0 + v1 * tau - (GRAV * tau * tau) / 2;
                    const p = arcAt(xt, y0, vx, JUMP_V, GRAV, dbAt);
                    const t2 = tau - dbAt,
                      v2 = launchVy(lx - p.x, ly - p.y, vx, GRAV);
                    return p.y + v2 * t2 - (GRAV * t2 * t2) / 2;
                  }
                : (x: number) => {
                    const tau = (x - xt) / vx;
                    return y0 + vy * tau - (GRAV * tau * tau) / 2;
                  };
            const apex = tag === 'double' ? Math.max(arc(xt + vx * dbAt), y0 + (v1 * v1) / (2 * GRAV)) : y0 + (Math.max(0, vy) * Math.max(0, vy)) / (2 * GRAV);
            const score =
              heightScore(ly, y0) +
              style -
              calm -
              hang(air, apex, Math.max(y0, ly)) +
              engage(xt, lx, ly, arc) +
              foeBonus(lx, ly) -
              recent(tag) -
              runPenalty(xt) +
              dx * 0.03 -
              // Every second in the air costs (floaty air reads as drifting): leaps are for chasms and tier changes.
              air * AIR_COST * (1.6 - 0.6 * w) -
              (same ? 1.6 - 1.1 * w : 0) -
              sl * (style + (tag === 'double' ? 1.4 : 0)) +
              (hash(lx * 3.1, T.id + decisions) - 0.5) * 0.35;
            out.push({ score, tag, build: () => [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain), ...built] });
            break; // one speed per (xt, lx) is enough
          }
        }
      }
    }

    // 2) Faces ahead: wall-run up and over, or catch the lip and mantle.
    for (const Wl of near) {
      const h = Wl.top - yAt(Math.min(edge, Wl.x0));
      if (h < 0.9 || h > 5.4 || Wl.x0 < xa + HALF - 0.02 || Wl.x0 > edge + HALF + 3.4) continue;
      if (Wl.x1 - Wl.x0 < 0.6) continue;
      // A pillar too thin to stand on can still be run up and popped clean over (never mantled onto).
      const thin = Wl.x1 - Wl.x0 < 0.7;
      const fx = Wl.x0;
      const xts = [edge - 0.9 + HALF, edge - 1.6 + HALF, edge - 2.4 + HALF, xa, edge]
        .map((x) => Math.min(x, edge, fx - HALF))
        .filter((x, i, all) => x >= xa - 0.01 && all.indexOf(x) === i);
      for (const xt of xts) {
        const y0 = yAt(xt);
        const vx = clamp(va, 5, 10);
        const vy = 9.9 * LIFT;
        const tc = (fx - HALF - xt) / vx;
        const atWall = tc < 0.035;
        const pc = atWall ? { x: xt, y: y0, vx: 0, vy: WALL_V - 2 } : arcAt(xt, y0, vx, vy, GRAV, tc);
        if (!atWall && (pc.y < y0 + 0.15 || pc.y > Wl.top - 0.7)) continue;
        if (!atWall) {
          const pre = sweep(near, xt, y0 + 0.001, vx, vy, GRAV, tc + 0.02);
          if (!pre || pre.type !== 'face' || pre.solid !== Wl) continue;
        }
        const wv = Math.max(WALL_V, pc.vy + 2);
        const reachTop = (wv * wv) / (2 * WALL_G) + pc.y;
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
        if (!atWall) built.push({ move: 'jump', kind: 'air', dur: tc, x0: xt, y0, vx, vy, g: GRAV, spin0: 0, spin1: 0 });
        let tag = '';
        let popAir = 0;
        // A pop that just clears the lip: run up only as fast as it takes to crest it at POP_VY, then snap over onto
        // the top (a full-speed run-up crested at 9 u/s and drifted 1.1 u over the lip for half a second).
        const wp = Math.max(pc.vy + 2, Math.sqrt(Math.max(0, 2 * WALL_G * (Wl.top + 0.08 - pc.y)) + POP_VY * POP_VY));
        // (recovery catches the lip and mantles where it can: hands on stone, no pop through the air)
        const mantle = (w < 0.4 || sl > SLOP_ON) && !thin && reachTop > Wl.top - 1.05;
        if (reachTop > Wl.top + 0.35 && wp <= wv * 1.15 && !mantle) {
          // Run up the face and pop over the lip (onto it, or clean over it).
          const disc = wp * wp - 2 * WALL_G * (Wl.top + 0.08 - pc.y);
          const tw = (wp - Math.sqrt(disc)) / WALL_G;
          const vyTop = wp - WALL_G * tw;
          for (const pvx of [clamp(va * 0.85, 4.5, 8), 3.2]) {
            const hit = sweep(near, fx - HALF, Wl.top + 0.08, pvx, vyTop, GRAV, 1.5);
            if (!hit || hit.type !== 'top' || hit.x < fx + 0.3 || hit.t > AIR_HARD) continue;
            const kick = w > 0.45 && hit.t > 0.32 && sl <= SLOP_ON ? TAU : 0;
            built.push({ move: 'wallrun', kind: 'wall', dur: tw, x0: fx - HALF, y0: pc.y, vx: 0, vy: wp, g: WALL_G, spin0: 0, spin1: 0 });
            built.push({ move: 'walljump', kind: 'air', dur: hit.t, x0: fx - HALF, y0: Wl.top + 0.08, vx: pvx, vy: vyTop, g: GRAV, spin0: 0, spin1: kick, sa: 0.1, sb: 0.9 });
            built.push(...finishOn([], hit, pvx, vyTop - GRAV * hit.t));
            tag = 'wallrun';
            popAir = hit.t;
            break;
          }
        }
        if (!tag && !thin && reachTop > Wl.top - 1.05) {
          const yl = Math.min(Wl.top - 0.95, reachTop - 0.05);
          const disc = Math.max(0, wv * wv - 2 * WALL_G * (yl - pc.y));
          const tw = Math.max(0.05, (wv - Math.sqrt(disc)) / WALL_G);
          built.push({ move: 'wallrun', kind: 'wall', dur: tw, x0: fx - HALF, y0: pc.y, vx: 0, vy: wv, g: WALL_G, spin0: 0, spin1: 0 });
          const scramble = sl > SLOP_ON;
          built.push({ move: 'ledge', kind: 'ledge', dur: 0.2 + 0.12 * sl, x0: fx - HALF, y0: yl, x1: fx + 0.45, y1: Wl.top, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0, ...(scramble ? { slop: 'scramble' as const } : {}) });
          built.push(openRun(Wl, fx + 0.45, Math.max(4, va * (0.7 - 0.15 * sl))));
          tag = 'ledge';
        }
        if (!tag) continue;
        const score =
          heightScore(Wl.top, y0) +
          0.5 +
          0.9 * w -
          (1 - w) * 0.5 +
          engage(xt, fx + 0.6, Wl.top) -
          recent(tag) -
          runPenalty(xt) -
          hang(popAir, 0, 0) +
          sl * (tag === 'wallrun' ? -1.6 : 0.9) +
          (hash(fx, xt) - 0.5) * 0.3;
        out.push({ score, tag, build: () => built });
        break;
      }
    }

    // 3) Chains over chasms: catch behind the anchor, swing through, release onto the far side.
    for (const f of level.features(xa + 1.5, xa + 14)) {
      const cord = f.kind === 'hook' && f.variant === 1;
      if (f.kind !== 'chain' && !cord) continue;
      const r = cord ? f.h : f.h + 0.95;
      const th0 = cord ? -0.72 : -0.62;
      const cx = f.x + r * Math.sin(th0),
        cy = f.y - r * Math.cos(th0);
      for (const xt of takeoffs) {
        if (xt > cx - 1.2) continue;
        const y0 = yAt(xt);
        const vx = clamp(va, 6, 11);
        const vy = launchVy(cx - xt, cy - y0, vx, GRAV);
        if (vy < 1 || vy > JUMP_V) continue;
        const tc = (cx - xt) / vx;
        if (sweep(near, xt, y0 + 0.001, vx, vy, GRAV, tc)) continue;
        if (inside(near, cx, cy, 0.8)) continue;
        const vyc = vy - GRAV * tc;
        const w0 = Math.max(1.6, (vx * Math.cos(th0) + vyc * Math.sin(th0)) / r);
        const gs = GRAV * SWING_G;
        let best: { th: number[]; rel: number; hit: Hit; rvx: number; rvy: number } | null = null;
        for (const rel of cord ? [0.72, 0.6, 0.85, 0.48] : [0.55, 0.7, 0.85, 0.42]) {
          const th: number[] = [th0];
          let a = th0,
            om = w0;
          const dt = 1 / 90;
          let ok = true;
          while (a < rel) {
            om += -(gs / r) * Math.sin(a) * dt;
            if (om < 0.6) {
              ok = false;
              break;
            }
            a += om * dt;
            th.push(Math.min(a, rel));
            if (th.length > 200) {
              ok = false;
              break;
            }
            const px = f.x + r * Math.sin(a),
              py = f.y - r * Math.cos(a);
            if (inside(near, px, py, 0.7)) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          const rx = f.x + r * Math.sin(rel),
            ry = f.y - r * Math.cos(rel);
          const rvx = r * om * Math.cos(rel),
            rvy = r * om * Math.sin(rel);
          const hit = sweep(near, rx, ry, rvx, rvy, GRAV, 2);
          if (!hit || hit.type !== 'top' || hit.x < f.x + 1.2 || hit.t > SWING_REL) continue;
          best = { th, rel, hit, rvx, rvy };
          break;
        }
        if (!best) continue;
        const b = best;
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
        built.push({ move: 'jump', kind: 'air', dur: tc, x0: xt, y0, vx, vy, g: GRAV, spin0: 0, spin1: 0 });
        const sdt = 1 / 90;
        built.push({ move: 'swing', kind: 'swing', dur: (b.th.length - 1) * sdt, x0: cx, y0: cy, vx: 0, vy: 0, g: 0, ax: f.x, ay: f.y, r, th: b.th, sdt, spin0: 0, spin1: 0, ...(cord ? { cord } : {}) });
        const flips = w > 0.35 && b.hit.t > 0.45 && sl <= SLOP_ON ? 1 : 0;
        const rs = -b.rel * 0.9;
        built.push({ move: flips ? 'flip' : 'fall', kind: 'air', dur: b.hit.t, x0: f.x + r * Math.sin(b.rel), y0: f.y - r * Math.cos(b.rel), vx: b.rvx, vy: b.rvy, g: GRAV, spin0: rs, spin1: flips ? TAU : 0, sa: 0.05, sb: 0.85, ...(cord ? { sure: true } : {}) });
        built.push(...finishOn([], b.hit, b.rvx, b.rvy - GRAV * b.hit.t));
        const air = tc + b.hit.t;
        const score =
          (cord ? 7 : 0) +
          heightScore(b.hit.y, y0) +
          0.2 + 2.1 * w - (tc + b.hit.t + b.th.length / 90) * AIR_COST * (1 - w) - recent('swing') - runPenalty(xt) + 0.3 + engage(xt, b.hit.x, b.hit.y) - Math.max(0, b.hit.t - AIR_SOFT) * 3 - (air > AIR_HARD + 0.8 ? 4 : 0) - sl * 2.2;
        out.push({ score, tag: cord ? 'cord' : 'swing', build: () => built });
        break;
      }
    }

    // 3b) v8: his cord. It catches a hook over a roof or up a shaft and hauls him over the lip.
    for (const f of level.features(xa - 0.5, xa + 15)) {
      if (f.kind !== 'hook' || f.variant !== 0) continue;
      const lip = f.x - f.w,
        top = f.y - f.h;
      if (lip < xa + HALF - 0.02 || lip > edge + 3 || top < yAt(Math.min(edge, lip)) + 1) continue;
      for (const back of [5, 4.2, 3.4, 2.6, 2.1, 1.6, 1.1, 0.7, HALF]) {
        const xt = Math.min(edge, lip - back);
        if (xt < xa - 0.01) continue;
        const y0 = yAt(xt);
        // along the cord until his feet clear the lip, or he is at it
        const slope = (f.y - 0.9 - y0) / Math.max(0.05, f.x - xt);
        let x1 = xt + (top + 0.35 - y0) / slope;
        const y1 = top + 0.35;
        if (x1 > lip - HALF - 0.04) {
          if (back > 1.2) continue; // (too flat from here: it would drag him into the wall)
          x1 = Math.max(xt, lip - HALF - 0.04);
        }
        const L = Math.hypot(x1 - xt, y1 - y0),
          v0 = 10,
          v1 = clamp(9 + L * 1.6, 13, 24);
        const vy = clamp((v1 * (y1 - y0)) / L, 8, 12.5),
          tilt = Math.atan2(x1 - xt, y1 - y0) * 0.7; // (he hangs along the cord)
        let done = false;
        for (const vx of [clamp(va * 0.8, 4.5, 7), 4.5, 3.2]) {
          const hit = sweep(near, x1, y1, vx, vy, GRAV, 1.6);
          if (!hit || hit.type !== 'top' || hit.x < lip + 0.2 || Math.abs(hit.y - top) > 1) continue;
          const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
          built.push({ move: 'swing', kind: 'zip', dur: (2 * L) / (v0 + v1), x0: xt, y0, x1, y1, v0, ax: f.x, ay: f.y, vx, vy, g: 0, spin0: 0, spin1: tilt });
          const flips = hit.t > 0.4 && sl <= SLOP_ON ? 1 : 0;
          built.push({ move: flips ? 'flip' : 'fall', kind: 'air', dur: hit.t, x0: x1, y0: y1, vx, vy, g: GRAV, spin0: tilt, spin1: flips ? TAU : 0, sa: 0.05, sb: 0.85, sure: true });
          built.push(...finishOn([], hit, vx, vy - GRAV * hit.t));
          // (it is there to be used: nothing else he could do here is worth more)
          out.push({ score: 9 - runPenalty(xt) - Math.abs(back - 3.4) * 0.1, tag: 'hook', build: () => built });
          done = true;
          break;
        }
        if (done && back <= 2.6) break;
      }
    }

    // 4) Walk or hop off the edge onto whatever is below.
    if (!ga.blocker) {
      const y0 = yAt(edge);
      for (const vy of [0, 5.2 * LIFT]) {
        const vx = Math.max(4, va);
        const hit = sweep(near, edge, y0 + 0.001, vx, vy, GRAV, 2.5, BODY, 1e-4, ga.chain);
        if (!hit || hit.type !== 'top') continue;
        const dy = hit.y - y0;
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, edge, ga.chain)];
        if (vy > 0) built.push(...jumpSegs(edge, y0, vx, vy, hit.t, flipsFor(hit.t, edge)));
        else built.push({ move: 'fall', kind: 'air', dur: hit.t, x0: edge, y0, vx, vy: 0, g: GRAV, spin0: 0, spin1: 0 });
        built.push(...finishOn([], hit, vx, vy - GRAV * hit.t));
        const fallArc = (x: number) => {
          const tau = (x - edge) / vx;
          return y0 + vy * tau - (GRAV * tau * tau) / 2;
        };
        const score =
          heightScore(hit.y, y0) -
          0.15 +
          foeBonus(hit.x, hit.y) +
          engage(edge, hit.x, hit.y, fallArc) -
          hang(hit.t, y0 + (vy * vy) / (2 * GRAV), Math.max(y0, hit.y)) -
          recent('fall') -
          runPenalty(edge) +
          (dy < -2.5 ? 0.3 * w : 0) +
          Math.min(hit.t, AIR_SOFT) * 0.4 * w;
        out.push({ score, tag: 'fall', build: () => built });
      }
    }

    // 5) Obstacles on this ground: slide under a beam, vault a low block.
    if (ga.blocker && ga.blocker.kind !== 'wall') {
      const o = ga.blocker.solid;
      const base = topAt(surfAt(ga.chain, o.x0), o.x0);
      const under = surfAt(ga.chain, o.x1 + 0.6);
      if (ga.blocker.kind === 'slide' && o.x1 + 0.6 < (ga.chain[ga.chain.length - 1].x1 - 0.3)) {
        const x0 = Math.max(xa, o.x0 - 0.9),
          len = o.x1 + 0.5 - x0;
        if (x0 < o.x0 - 0.25) {
          const vx = Math.max(6.5, va);
          const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, x0, ga.chain)];
          const sSurf = surfAt(ga.chain, x0);
          built.push(groundSeg('slide', sSurf, x0, vx, len / vx, 0, false, undefined, ga.chain.slice(ga.chain.indexOf(sSurf))));
          built.push(openRun(under, x0 + len, vx, ga.chain));
          out.push({ score: 0.7 + 0.4 * w - recent('slide') - runPenalty(x0) + engage(x0 + len, x0 + len, base), tag: 'slide', build: () => built });
        }
      }
      if (ga.blocker.kind === 'vault') {
        // Clear both corners of the block by a hair, land wherever that carries us.
        for (const back of [1.0, 1.6, 2.4]) {
          const xt = Math.max(xa, o.x0 - HALF - back);
          if (xt > o.x0 - HALF - 0.45) continue;
          const y0 = topAt(surfAt(ga.chain, xt), xt);
          const vx = Math.max(6.5, va);
          const ta = (o.x0 - HALF - xt) / vx,
            tb = (o.x1 + HALF - xt) / vx;
          const lift = o.top + 0.08 - y0;
          const vy = Math.max((lift + (GRAV * ta * ta) / 2) / ta, (lift + (GRAV * tb * tb) / 2) / tb) + 0.2;
          if (vy > JUMP_V) continue;
          const hit = sweep(near, xt, y0 + 0.001, vx, vy, GRAV, 1.5, 0.5, 1e-4, ga.chain);
          if (!hit || hit.type !== 'top' || hit.x < o.x1 - 0.1) continue;
          const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
          built.push({ move: 'vault', kind: 'air', dur: hit.t, x0: xt, y0, vx, vy, g: GRAV, spin0: 0, spin1: 0 });
          built.push(...finishOn([], hit, vx, vy - GRAV * hit.t));
          out.push({ score: 0.6 + 0.3 * w - recent('vault') - runPenalty(xt) + base * 0, tag: 'vault', build: () => built });
          break;
        }
        // Too close for a running vault: plant a hand on it and spring over.
        const xt = Math.max(xa, Math.min(edge, o.x0 - HALF - 0.05));
        const y0 = topAt(surfAt(ga.chain, xt), xt);
        for (const past of [1.0, 1.5, 2.2]) {
          const x1 = o.x1 + past;
          const landS = ga.chain.find((c) => x1 >= c.x0 + 0.1 && x1 <= c.x1 - 0.1);
          if (!landS) continue;
          const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
          const dur = 0.2 + (x1 - xt) / Math.max(7, va);
          built.push({ move: 'vault', kind: 'ledge', dur, x0: xt, y0, x1, y1: topAt(landS, x1), peak: o.top + 0.12, xc: o.x1 + HALF + 0.02, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0 });
          built.push(openRun(landS, x1, Math.max(5, va * 0.8), ga.chain.slice(ga.chain.indexOf(landS))));
          out.push({ score: 0.3 + 0.2 * w - recent('vault') - runPenalty(xt), tag: 'vault', build: () => built });
          break;
        }
      }
    }

    // 6) A power slide or a forward roll along open ground: momentum moves that break up a long run.
    {
      const v = Math.max(6, va);
      for (const [move, dur, spin] of [
        ['slide', 0.42, 0],
        ['roll', 0.36, TAU],
      ] as const) {
        const xt = Math.min(edge, xa + 0.4 + 0.8 * hash(xa, decisions + 3));
        const len = v * dur;
        if (xt + len > edge - 0.6 || (ga.blocker && xt + len > ga.blocker.solid.x0 - HALF - 1.2)) continue;
        // Along the ground chain, across flush seams (the clearance check keeps the low body out of steps).
        const surf = surfAt(ga.chain, xt);
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
        built.push(groundSeg(move, surf, xt, v, dur, spin, false, undefined, ga.chain.slice(ga.chain.indexOf(surf))));
        built.push(openRun(surf, xt + len, v, ga.chain.slice(ga.chain.indexOf(surf))));
        const score = 0.1 + 0.35 * w - recent(move) * 1.5 - runPenalty(xt) + engage(xt + len, xt + len, topAt(surf, xt + len)) + (hash(xt, 11) - 0.5) * 0.2 - sl * 1.2;
        out.push({ score, tag: move, build: () => built });
      }
    }

    // 8) Option C, off cue: a jump that comes up short of a higher lip (feet against the face, hands on the edge) and
    //    a scramble up over it; and a trip on open ground. Only while the rider is off the cue.
    if (sl > SLOP_ON) {
      for (const T of near) {
        if (T.x0 < xa + 1.4 || T.x0 > Math.min(edge + 3.2, xa + 9) || T.x1 - T.x0 < 1) continue;
        const top = topAt(T, T.x0);
        const xt = Math.min(edge, T.x0 - HALF - 1.1 - 0.6 * hash(T.id, decisions));
        if (xt < xa + 0.05) continue;
        const y0 = yAt(xt);
        if (top - y0 < 0.55 || top - y0 > 2.6) continue;
        const fx = T.x0 - HALF;
        const vx = clamp(va * 0.85, JUMP_VX_MIN, 9);
        // Aim the feet 0.5 u under the lip: he reaches the face low, catches the edge and hauls himself up.
        const vy = launchVy(fx - xt, top - 0.5 - y0, vx, GRAV);
        if (vy < 2.4 || vy > JUMP_V) continue;
        const hit = sweep(near, xt, y0 + 0.001, vx, vy, GRAV, 1.2, BODY, 1e-4, ga.chain);
        if (!hit || hit.type !== 'face' || hit.solid !== T) continue;
        const hy = arcAt(xt, y0, vx, vy, GRAV, hit.t).y;
        if (hy > top - 0.25 || hy < top - 1.05) continue;
        const x1 = Math.min(T.x1 - HALF, T.x0 + 0.45);
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain)];
        built.push({ move: 'jump', kind: 'air', dur: hit.t, x0: xt, y0, vx, vy, g: GRAV, spin0: 0, spin1: 0, slop: 'flail' });
        built.push({ move: 'ledge', kind: 'ledge', dur: 0.26 + 0.14 * sl, x0: fx, y0: hy, x1, y1: top, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0, slop: 'scramble' });
        built.push(openRun(T, x1, Math.max(3, va * 0.5)));
        out.push({ score: 0.6 + 1.6 * sl - (now - shortAt < SHORT_EVERY ? 3 : 0) - runPenalty(xt) + heightScore(top, y0) * 0.3 + engage(xt, x1, top), tag: 'short', build: () => built });
        break;
      }
      const lastTrip = history.lastIndexOf('trip');
      const xt = Math.min(edge, xa + 0.3 + 0.7 * hash(xa, decisions + 5));
      const v = Math.max(3, va * 0.55);
      if (xt + v * STUMBLE_S < edge - 1 && !(ga.blocker && xt + v * STUMBLE_S > ga.blocker.solid.x0 - HALF - 1.2)) {
        const surf = surfAt(ga.chain, xt);
        const trip = groundSeg('land', surf, xt, v, STUMBLE_S, 0, false, undefined, ga.chain.slice(ga.chain.indexOf(surf)));
        trip.slop = 'stumble';
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, xt, ga.chain), trip];
        built.push(openRun(surf, xt + v * STUMBLE_S, Math.max(3, va * 0.6), ga.chain.slice(ga.chain.indexOf(surf))));
        const since = now - tripAt;
        out.push({ score: 0.4 + 1.3 * sl - (since < STUMBLE_EVERY ? 3 : 0) - (lastTrip >= history.length - 2 && lastTrip >= 0 ? 2 : 0) + engage(xt, xt, yAt(xt)), tag: 'trip', build: () => built });
      }
    }

    // 7) Keep running on flowing ground (the anti-flat penalty keeps this short in work).
    if (ga.chain.length > 1 || edge - xa > 3) {
      // Leave a run-up before the edge so the next decision still has take-off choices.
      // Sized by the run's own pace (slower while ahead of the sim) and what is left of the run budget, so a run is
      // always an option: when the budget is spent the next decision has to move (a slide, a roll, a vault or a leap).
      const target = Math.min(ga.chain.length > 1 ? ga.chain[0].x1 : edge - 3.2, xa + Math.max(0.9, runV * Math.max(0.35, maxRun() - before) * 0.9));
      if (target > xa + 0.8) {
        const s2 = surfAt(ga.chain, target);
        const built: Seg[] = [groundSeg('run', S, xa, va, 0, 0, true, Math.min(target, edge), ga.chain)];
        built.push(openRun(surfAt(ga.chain, built[0].xEnd!), built[0].xEnd!, va, ga.chain));
        const xe = Math.min(target, edge);
        out.push({ score: 0.1 - runPenalty(target) * 1.2 + (1 - w) * 0.9 - recent('run') * 0.3 + engage(xe, xe, yAt(xe)), tag: 'run', build: () => built });
      }
    }
    return out;
  }

  /** Emergency exit when nothing scores: any jump (or double) from where the hero stands that lands ahead. */
  function rescue(run: Seg): Seg[] | null {
    const S = run.surf!;
    const ga = groundAhead(S, run.x0);
    const near = solidsNear(run.x0 - 2, run.x0 + 24);
    for (const xt of [Math.max(run.x0, ga.edge), run.x0]) {
      const y0 = topAt(surfAt(ga.chain, xt), xt);
      for (const vy1 of [JUMP_V, 9 * LIFT, 6 * LIFT])
        for (const vx of [7, 9, 5, 11, 3.5, 13, 2])
          for (const vy2 of [0, DOUBLE_V, 7 * LIFT]) {
            const out: Seg[] = [groundSeg('run', S, run.x0, vx, 0, 0, true, xt, ga.chain)];
            let hit: Hit | null;
            if (!vy2) {
              hit = sweep(near, xt, y0 + 0.001, vx, vy1, GRAV, 3, BODY, 1e-4, ga.chain);
              if (!hit || hit.type !== 'top' || hit.x < xt + 0.5) continue;
              out.push(...jumpSegs(xt, y0, vx, vy1, hit.t, 0));
              out.push(...finishOn([], hit, vx, vy1 - GRAV * hit.t));
            } else {
              const at = (vy1 / GRAV) * 0.8;
              if (sweep(near, xt, y0 + 0.001, vx, vy1, GRAV, at, BODY, 1e-4, ga.chain)) continue;
              const p = arcAt(xt, y0, vx, vy1, GRAV, at);
              hit = sweep(near, p.x, p.y, vx, vy2, GRAV, 3);
              if (!hit || hit.type !== 'top' || hit.x < xt + 0.5) continue;
              out.push(...jumpSegs(xt, y0, vx, vy1, at, 0, { at, vy: vy2, T2: hit.t, flips: 0 }));
              out.push(...finishOn([], hit, vx, vy2 - GRAV * hit.t));
            }
            if (shortOf(out) && clear(out, false)) return out;
          }
    }
    // Last resort: run up whatever face is ahead and haul over its lip, however tall.
    const xa = run.x0;
    const faces = near.filter((q) => q.x0 > xa - 0.01 && q.x0 - HALF <= Math.max(xa, ga.edge) + 0.6 && q.x1 - q.x0 > 0.8).sort((a, b) => a.x0 - b.x0);
    for (const Wl of faces) {
      const xt = clamp(Wl.x0 - HALF, xa, Math.max(xa, ga.edge));
      const y0 = topAt(surfAt(ga.chain, xt), xt);
      const top = topAt(Wl, Wl.x0);
      if (top < y0 + 0.5 || top > y0 + 8) continue;
      const x1 = Math.min(Wl.x1 - HALF, Wl.x0 + 0.45);
      const yl = Math.max(y0, top - 0.95);
      const out: Seg[] = [groundSeg('run', S, xa, Math.max(4, planSpeed()), 0, 0, true, xt, ga.chain)];
      if (yl > y0 + 0.05) out.push({ move: 'wallrun', kind: 'ledge', dur: 0.12 + (yl - y0) * 0.075, x0: xt, y0, x1: xt, y1: yl, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0 });
      out.push({ move: 'ledge', kind: 'ledge', dur: 0.22, x0: xt, y0: yl, x1, y1: top, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0 });
      out.push(openRun(Wl, x1, Math.max(4, planSpeed() * 0.7)));
      if (shortOf(out) && clear(out, false)) return out;
    }
    return null;
  }

  /** Body height used for clearance checks by move: tucked in the air, low in slides and rolls. */
  const bodyFor = (m: Move) =>
    m === 'slide' || m === 'roll' ? 0.42 : m === 'vault' ? 0.68 : m === 'flip' || m === 'double' || m === 'ledge' ? 0.55 : m === 'run' || m === 'sprint' || m === 'wallrun' ? BODY - 0.08 : 0.7;
  /** Can a hero standing at x on this ground ever leave it forward? Headroom for a jump somewhere ahead, or an edge
   *  that drops onto something. A slab low over the whole stretch with nothing below its end is a pocket: the only way
   *  on would be the watchdog's haul up through the slab. */
  function hasExit(surf: Solid, x: number) {
    const ga = groundAhead(surf, x);
    const near = solidsNear(x - 1, ga.edge + 10);
    for (let xs = x; ; xs = Math.min(ga.edge, xs + 0.5)) {
      if (!inside(near, xs, topAt(surfAt(ga.chain, xs), xs) + 0.002, BODY + 1.2, 0.04)) return true;
      if (xs >= ga.edge) break;
    }
    if (ga.blocker) return false;
    const y = topAt(ga.last, ga.edge);
    for (const vx of [3, 6, 9]) {
      const hit = sweep(near, ga.edge, y + 0.001, vx, 0, GRAV, 2.5, BODY, 1e-4, ga.chain);
      if (hit && hit.type === 'top') return true;
    }
    return false;
  }

  /** Sample a planned move list and refuse any that passes through the level. */
  function clear(list: readonly Seg[], strict = true) {
    const lo = list[0].x0 - 2;
    let hi = lo + 4;
    for (const q of list) hi = Math.max(hi, q.x0 + 6, Number.isFinite(q.xEnd ?? NaN) ? q.xEnd! + 2 : 0);
    const near = solidsNear(lo, hi + 14);
    for (const q of list) {
      const body = bodyFor(q.move);
      if (q.kind === 'ground' && q.elastic) {
        const end = Number.isFinite(q.xEnd!) ? q.xEnd! : q.x0;
        const ch = q.chain ?? [q.surf!];
        for (let x = q.x0; x <= end + 1e-6; x += 0.2) {
          const hitS = inside(near, x, topAt(surfIn(ch, x), x) + 0.002, body, 0.06, 0.3);
          if (hitS) {
            debug?.(`  run ${q.move} x${x.toFixed(2)} into ${hitS.id}`);
            return false;
          }
        }
        continue;
      }
      const n = Math.max(2, Math.ceil(q.dur * 90));
      for (let k = 1; k <= n; k++) {
        const e = evalSeg(q, (q.dur * k) / n, false);
        const hitS = inside(near, e.x, e.y + 0.002, body, 0.06, q.kind === 'ground' ? 0.3 : 0);
        if (hitS) {
          debug?.(`  ${q.move} at ${e.x.toFixed(2)},${e.y.toFixed(2)} into ${hitS.id}`);
          return false;
        }
      }
    }
    // Never end on ground with no way forward.
    const tail = list[list.length - 1];
    if (tail.kind === 'ground' && tail.elastic && !Number.isFinite(tail.xEnd!) && !hasExit(tail.surf!, tail.x0)) {
      debug?.(`  ends in a pocket at ${tail.x0.toFixed(2)}`);
      return false;
    }
    // Never land with no run-up in front of something low: it could only be cleared from a standstill.
    if (strict && tail.kind === 'ground' && tail.elastic && !Number.isFinite(tail.xEnd!)) {
      const ga = groundAhead(tail.surf!, tail.x0);
      if (ga.blocker && ga.blocker.kind !== 'wall' && ga.blocker.solid.x0 - HALF - tail.x0 < 1.15) {
        debug?.(`  lands ${tail.x0.toFixed(2)} before ${ga.blocker.solid.id}`);
        return false;
      }
    }
    return true;
  }

  /** With something standing in the road: does this plan end short of it, on its deck once it is that far on? */
  function shortOf(list: readonly Seg[]) {
    const h = drive.halt;
    if (!h) return true;
    const e = endOf(list[list.length - 1]);
    return e.x <= h.x + 0.02 && (e.x < h.x0 || Math.abs(e.y - h.y) < 0.1);
  }
  /** The last run-up: the deck's open ground carries him all the way to whatever stands on it. */
  const runUp = (run: Seg) => {
    const h = drive.halt;
    return !!h && run.x0 <= h.x + 0.02 && h.x - run.x0 < RUN_UP && Math.abs(topAt(run.surf!, run.x0) - h.y) < 0.1 && groundAhead(run.surf!, run.x0).edge >= h.x - 0.02;
  };

  /** Decide the open run at the end of the plan. Returns false when stuck. */
  function decide(): boolean {
    const run = segs[segs.length - 1];
    if (!run || run.kind !== 'ground' || !run.elastic || Number.isFinite(run.xEnd!)) return true;
    if (run === segs[0]) {
      // the hero is already partway along it, maybe over a seam onto the next surface
      run.x0 = gx;
      run.surf = surfIn(run.chain ?? [run.surf!], gx);
    }
    if (runUp(run)) {
      run.chain = groundAhead(run.surf!, run.x0).chain;
      return false;
    }
    decisions++;
    const cands = candidates(run);
    // (with something in the road the way onto its deck comes first, whatever the line)
    const h = drive.halt;
    if (h)
      for (const c of cands) {
        const list = c.build(),
          e = endOf(list[list.length - 1]);
        if (e.x > h.x0 && e.x <= h.x + 0.02 && Math.abs(e.y - h.y) < 0.1) c.score += 6;
      }
    cands.sort((a, b) => b.score - a.score);
    let best: Cand | null = null;
    let built: Seg[] | null = null;
    let pass = 0;
    for (const c of cands.slice(0, 30).concat(cands.slice(0, 30))) {
      // Second pass: accept a landing short of a low block (the next decision can still hop it).
      const strict = !best && built === null && cands.indexOf(c) >= 0 && pass++ < Math.min(30, cands.length);
      const b = c.build();
      // (never back to a take-off he has already run past)
      const ok = !(b[0].xEnd! < run.x0 - 0.05) && shortOf(b) && clear(b, strict);
      debug?.(`cand ${c.tag} ${c.score.toFixed(2)} ${ok ? 'ok' : 'blocked'} from ${run.x0.toFixed(2)}`);
      if (ok) {
        best = c;
        built = b;
        break;
      }
    }
    if (!built) {
      stuckS += 1 / 30;
      if (stuckS < 0.35) {
        const open = groundAhead(run.surf!, run.x0);
        run.chain = open.chain;
        run.xEnd = Math.max(run.x0, open.edge);
        run.xEnd = Number.isFinite(run.xEnd) ? run.xEnd : run.x0;
        // Mark as a temporary stop: re-decided next frame.
        (run as Seg & { stop?: boolean }).stop = true;
        return false;
      }
      built = rescue(run);
      if (!built) return false;
    }
    stuckS = 0;
    history.push(best?.tag ?? 'rescue');
    if (best?.tag === 'trip') tripAt = now;
    if (best?.tag === 'short') shortAt = now;
    if (history.length > 6) history.shift();
    // The first built seg replaces the open run (same surface/start, now with an end).
    const head = built[0];
    run.xEnd = head.xEnd;
    run.move = head.move;
    run.chain = head.chain;
    segs.push(...built.slice(1));
    return true;
  }

  /** Estimated start time of segment i. */
  function startOf(i: number) {
    let t = t0;
    for (let k = 0; k < i; k++) t += durOf(segs[k], k === 0);
    return t;
  }
  function durOf(s: Seg, live: boolean) {
    if (s.kind === 'ground' && s.elastic) {
      const x = live ? gx : s.x0;
      const v = Math.max(0.8, live ? Math.max(gv, drive.speed * 0.8) : Math.max(s.vx, drive.speed * 0.8));
      const end = Number.isFinite(s.xEnd!) ? s.xEnd! : x;
      return Math.max(0, end - x) / v + (live ? now - t0 : 0);
    }
    return s.dur;
  }

  /** Seconds the hero will already have spent on the ground when this run starts. */
  function groundBefore(run: Seg) {
    const i = segs.indexOf(run);
    if (i <= 0) return groundS;
    let g = 0;
    for (let k = i - 1; k >= 0; k--) {
      const p = segs[k];
      if (p.kind !== 'ground' || p.move === 'slide' || p.move === 'roll' || p.move === 'dash') break;
      g += k === 0 ? groundS + durOf(p, true) - (now - t0) : durOf(p, false);
    }
    return g;
  }

  function extend() {
    for (let guard = 0; guard < 6; guard++) {
      const L = segs[segs.length - 1] as (Seg & { stop?: boolean }) | undefined;
      if (!L || L.kind !== 'ground' || !L.elastic) return;
      if (L.stop) {
        // Waiting at an edge: retry once the hero has arrived there.
        if (segs.length !== 1 || gx < L.xEnd! - 0.05) return;
        L.stop = false;
        L.xEnd = Infinity;
      }
      if (Number.isFinite(L.xEnd!)) return;
      if (segs.length > 1 && startOf(segs.length - 1) > now + HORIZON) return;
      if (!decide()) return;
    }
  }

  function enter(i: number, at: number) {
    // segs[0] finished at time `at`; begin the next one.
    const prev = segs.shift()!;
    t0 = at;
    const s = segs[0];
    if (!s) {
      const e = endOf(prev);
      const surf = level.solids(e.x - 0.5, e.x + 0.5).find((q) => e.x >= q.x0 && e.x <= q.x1 && Math.abs(topAt(q, e.x) - e.y) < 0.3);
      if (surf) segs.push(openRun(surf, e.x, e.vx));
      else segs.push(...fallFrom(e.x, e.y, e.vx, e.vy));
    }
    const cur = segs[0];
    if (cur.kind === 'ground') {
      gx = cur.x0;
      gv = prev.kind === 'ground' ? (prev.elastic ? gv : prev.vx) : cur.vx;
    }
    if (prev.kind !== 'ground') groundS = 0;
    else if (prev.move !== 'slide' && prev.move !== 'roll') groundS += prev.elastic ? 0 : prev.dur;
    void i;
  }
  /** Fall from a point until something catches the hero (used when a plan runs out mid-air). */
  function fallFrom(x: number, y: number, vx: number, vy: number): Seg[] {
    const near = solidsNear(x - 2, x + 20);
    const hit = sweep(near, x, y, vx, vy, GRAV, 4);
    if (!hit || hit.type !== 'top') {
      // Nothing below: glide forward onto the highest ground ahead (should never happen in a valid level).
      const s = near.filter((q) => q.x1 > x + 1).sort((a, b) => a.x0 - b.x0)[0] ?? near[0];
      return [openRun(s, Math.max(s.x0, Math.min(s.x1, x + 1)), Math.max(4, vx))];
    }
    return [{ move: 'fall', kind: 'air', dur: hit.t, x0: x, y0: y, vx, vy, g: GRAV, spin0: 0, spin1: 0 }, ...finishOn([], hit, vx, vy - GRAV * hit.t)];
  }

  function advance(t: number) {
    let guard = 0;
    while (guard++ < 40) {
      const s = segs[0];
      if (!s) return;
      if (s.kind === 'ground' && s.elastic) {
        let end = s.xEnd!;
        if (!Number.isFinite(end)) {
          // An undecided run may only go as far as open ground allows (never into a wall), and it knows that ground:
          // kept to the surface it began on, he was drawn stuck at its seam while the run went on without him.
          s.surf = surfIn(s.chain ?? [s.surf!], gx);
          const open = groundAhead(s.surf, gx);
          s.chain = open.chain;
          end = Math.max(gx, open.edge);
        }
        let tc = Math.max(now, t0);
        while (tc < t - 1e-9) {
          const dt = Math.min(1 / 60, t - tc);
          const next = segs[1];
          // Speed spring: the rider's speed, nudged toward the sim's own position; blend to the take-off speed.
          const gap = drive.nominal - gx;
          let target = clamp(drive.speed + clamp(gap * 1.6, -drive.speed * 0.7, 5 + drive.speed * 0.5), 0, 18);
          if (next && next.kind !== 'ground') {
            const left = end - gx;
            const k = clamp(1 - left / Math.max(0.6, next.vx * 0.25), 0, 1);
            target = target + (Math.max(next.vx, 0) - target) * k;
            if (left < 2.5) target = Math.max(target, Math.min(next.vx, 4));
          } else if (next && next.kind === 'ground' && next.move === 'slide') target = Math.max(target, next.vx * 0.9);
          const plant = drive.plant ?? 1;
          if (plant < 1) {
            target *= plant;
            gv += (target - gv) * (1 - Math.exp(-22 * dt));
          } else gv += (target - gv) * (1 - Math.exp(-7 * dt));
          const cap = drive.cap !== undefined && gx <= drive.cap ? drive.cap : Infinity;
          if (cap < Infinity) {
            target = Math.min(target, (cap - gx) * 6);
            gv = Math.min(gv, Math.max(target, (cap - gx) * 10));
          }
          if (gv < 0.02 && target < 0.02) gv = 0;
          const nx = Math.min(gx + gv * dt, cap);
          if (nx >= end - 1e-9 && Number.isFinite(s.xEnd!) && !(s as Seg & { stop?: boolean }).stop) {
            const used = gv > 1e-6 ? (end - gx) / gv : 0;
            gx = end;
            tc += used;
            now = tc;
            enter(0, tc);
            break;
          }
          gx = Math.min(nx, end);
          tc += dt;
          groundS += dt;
          now = tc;
        }
        if (tc >= t - 1e-9) {
          now = t;
          return;
        }
        continue;
      }
      const end = t0 + s.dur;
      if (t < end) {
        now = t;
        return;
      }
      now = end;
      enter(0, end);
    }
  }

  function poseAt(): HeroPose {
    const s = segs[0];
    if (!s) return last;
    const tau = Math.max(0, now - t0);
    const e = evalSeg(s, tau, true);
    let move = s.move;
    if (s.kind === 'ground' && s.elastic) move = gv > 10 ? 'sprint' : 'run';
    const grounded = s.kind === 'ground';
    // Lean: forward with speed on the ground, into the slope, back on a hard landing.
    leanTarget = grounded ? clamp(e.vx / 40, -0.1, 0.32) + (move === 'land' ? -0.15 : 0) : clamp(e.vy / 60, -0.25, 0.2);
    // Option C: a trip pitches him forward and he catches himself; a heavy landing buckles back.
    const sl = slop();
    if (s.slop === 'stumble') leanTarget = s.dur > 0.25 ? 0.75 * Math.sin(Math.PI * clamp(e.u * 1.15, 0, 1)) - 0.1 : -0.3;
    let spin = e.spin % TAU;
    if (s.slop === 'flail') spin += 0.2 * sl * Math.sin(tau * 21) * Math.min(1, tau * 6);
    let next: HeroPose['next'];
    if (segs[1]) {
      const inS = Math.max(0, startOf(1) - now);
      next = { move: segs[1].move, inS };
    }
    // His cord flies out over the last of the run-up, holds while it hauls him, and snaps back once he lets go.
    let cord: HeroPose['cord'];
    if (roped(s)) {
      cord = { x: s.ax!, y: s.ay!, k: 1 };
      cordOff = { x: s.ax!, y: s.ay!, at: now };
    } else if (roped(segs[1])) {
      const inS = startOf(1) - now;
      if (inS < CORD_S) cord = { x: segs[1].ax!, y: segs[1].ay!, k: clamp(1 - inS / CORD_S, 0, 1) };
    } else if (now - cordOff.at < CORD_S && now >= cordOff.at) cord = { x: cordOff.x, y: cordOff.y, k: 1 - (now - cordOff.at) / CORD_S };
    const moveS = s.kind === 'ground' && s.elastic ? Math.max(0, now - t0) : tau;
    const moveT = s.kind === 'ground' && s.elastic ? fr(moveS * 1.6) : e.u;
    last = {
      x: e.x,
      y: e.y,
      vx: e.vx,
      vy: e.vy,
      move,
      moveT,
      moveS,
      grounded,
      lean,
      spin,
      ...(next ? { next } : {}),
      ...(cord ? { cord } : {}),
      // (a landed blow's stagger fades out across its landing; the knock-back hop holds it full)
      ...(s.slop ? { slop: { kind: s.slop, k: s.slop === 'hurt' ? (s.kind === 'ground' ? clamp(1 - e.u, 0, 1) : 1) : sl, ...(s.slopDir ? { dir: s.slopDir } : {}) } } : {}),
    };
    return last;
  }

  /** The nearest spot to x (forward first) where the hero stands on an open top, clear of every solid. */
  function standAt(x: number, reach = 8): { surf: Solid; x: number } | null {
    for (let k = 0; k <= reach * 4; k++) {
      const dx = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.25;
      const sx = x + (dx < 0 ? dx * 0.6 : dx);
      const near = level.solids(sx - 1.2, sx + 1.2);
      let best: Solid | undefined;
      for (const s of near) {
        if (sx < s.x0 + HALF || sx > s.x1 - HALF) continue;
        if (inside(near, sx, topAt(s, sx) + 0.002, BODY, 0.06)) continue;
        if (!best || topAt(s, sx) > topAt(best, sx)) best = s;
      }
      if (best) return { surf: best, x: sx };
    }
    return null;
  }

  function reset(t: number, x: number, speed: number) {
    now = t;
    t0 = t;
    segs = [];
    history.length = 0;
    groundS = 0;
    stuck = { x, t, inS: 0 };
    // Stand on the highest open top near x (never inside a block: a cold start in a gap under a ledge once buried
    // the hero for a whole stage).
    const at = standAt(x, 10);
    if (!at) return;
    gx = clamp(at.x, at.surf.x0, at.surf.x1);
    gv = speed;
    segs.push(openRun(at.surf, gx, speed));
  }

  /** Watchdog: progress made by the hero, and seconds spent inside a solid. */
  let stuck = { x: 0, t: 0, inS: 0 };
  /** Never stall: if the hero has not advanced while the rider moves (or is somehow inside a block), haul him up
   *  and over onto the next open top ahead. Runs every frame; cheap unless it fires. */
  function unstick(t: number, dt: number) {
    const p = last;
    const near = solidsNear(p.x - 1, p.x + 1);
    const buried = p.grounded && !!inside(near, p.x, p.y + 0.002, bodyFor(p.move), 0.09, 0.3);
    stuck.inS = buried ? stuck.inS + dt : 0;
    // Climbing a face or swinging on a chain is progress even with no x to show for it.
    if (p.x > stuck.x + 0.35 || drive.speed < 1.5 || p.move === 'wallrun' || p.move === 'swing') stuck = { x: p.x, t, inS: stuck.inS };
    const stalled = t - stuck.t > 0.6;
    if (!stalled && stuck.inS < 0.15) return;
    // (never past what stands in the road: he is hauled onto its deck, or he is already there and waits)
    const h = drive.halt;
    if (h && p.x >= h.x0 && Math.abs(p.y - h.y) < 0.3) return;
    let at = standAt(p.x + 1.6, 10);
    if (h && at && at.x > h.x0 - 0.3) at = standAt(Math.min(h.x, h.x0 + 1), 1);
    if (!at || at.x <= p.x) return;
    const top = topAt(at.surf, at.x);
    // Over anything standing between here and there (a haul never passes through a pillar).
    let over = Math.max(p.y, top);
    for (const q of level.solids(p.x, at.x)) if (q.x1 > p.x + HALF && q.x0 < at.x - HALF && q.bottom < over + BODY) over = Math.max(over, q.top);
    const peak = over + 0.5;
    const dur = clamp(0.22 + (at.x - p.x) * 0.04 + Math.abs(top - p.y) * 0.05, 0.25, 0.6);
    splice([
      { move: 'ledge', kind: 'ledge', dur, x0: p.x, y0: p.y, x1: at.x, y1: top, peak, xc: at.x - 0.05, vx: 0, vy: 0, g: 0, spin0: 0, spin1: 0 },
      openRun(at.surf, at.x, Math.max(4, drive.speed)),
    ]);
    stuck = { x: at.x, t, inS: 0 };
    debug?.(`unstick ${p.x.toFixed(2)} -> ${at.x.toFixed(2)}`);
  }

  function predict(t: number) {
    if (!segs.length) return { x: last.x, y: last.y, grounded: last.grounded };
    let ts = t0;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const live = i === 0;
      const d = durOf(s, live);
      if (t <= ts + d || i === segs.length - 1) {
        const tau = Math.max(0, t - ts);
        if (s.kind === 'ground' && s.elastic) {
          const x0 = live ? gx : s.x0;
          const v = live ? Math.max(gv, drive.speed * 0.8) : Math.max(s.vx, drive.speed * 0.8);
          const dtau = live ? Math.max(0, t - now) : tau;
          let x = x0 + v * dtau;
          if (Number.isFinite(s.xEnd!)) x = Math.min(x, s.xEnd!);
          if (drive.halt && x0 <= drive.halt.x) x = Math.min(x, drive.halt.x);
          const ch = s.chain ?? [s.surf!];
          x = clamp(x, ch[0].x0, ch[ch.length - 1].x1);
          return { x, y: topAt(surfIn(ch, x), x), grounded: true };
        }
        const e = evalSeg(s, Math.min(tau, s.dur), false);
        return { x: e.x, y: e.y, grounded: s.kind === 'ground' };
      }
      ts += d;
    }
    return { x: last.x, y: last.y, grounded: last.grounded };
  }

  /** Index of the last elastic run that starts before x, or -1. */
  function footingAt(x: number) {
    let g = -1;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.kind === 'ground' && s.elastic && (i === 0 ? gx : s.x0) < x) g = i;
    }
    return g;
  }

  /** Replace the plan from now with `next`, keeping the current state continuous. */
  function splice(next: Seg[]) {
    segs = next;
    t0 = now;
    const s = segs[0];
    if (s && s.kind === 'ground') {
      gx = s.x0;
      gv = s.elastic ? gv : s.vx;
    }
  }

  function attack(id: number, at: number, fx: number, fy: number, weight: number): Move | null {
    const tau = at - now;
    if (tau < 0.06 || tau > 0.6) return null;
    if (segs[0] && (roped(segs[0]) || segs[0].sure || (roped(segs[1]) && startOf(1) - now < CORD_S))) return null; // (the cord has him)
    const p = predict(at);
    const dxp = fx - p.x,
      dyp = fy - p.y;
    if (dxp > -0.4 && dxp < REACH + 0.5 && Math.abs(dyp) < 1.0) return null; // the plan already meets it
    const cur = poseAt();
    const target = { x: fx - REACH * 0.75, y: fy };
    // A victim he has already run past comes to the blade (the placer's yank): turning back to hop at it left the
    // hero trailing a running boss off screen.
    if (target.x < cur.x - BACK_INTERCEPT) return null;
    if (drive.halt && target.x > drive.halt.x) return null; // (what stands in the road stops him; the victim comes to the blade)
    const near = solidsNear(cur.x - 2, target.x + 6);
    const s0 = segs[0];
    // Same ground, victim ahead: a dash along it.
    if (cur.grounded && s0?.surf && Math.abs(target.y - cur.y) < 0.35 && target.x > cur.x + 0.3) {
      const ga = groundAhead(s0.surf, cur.x);
      if (target.x <= ga.edge) {
        const v = (target.x - cur.x) / tau;
        if (v <= 24) {
          const surf = surfAt(ga.chain, cur.x);
          // (along the whole chain: held to one surface he stuck at its seam, then jumped to the end)
          const dash = groundSeg('dash', surf, cur.x, v, tau, 0, false, undefined, ga.chain.slice(ga.chain.indexOf(surf)));
          dash.strike = id;
          splice([dash, openRun(surf, target.x, Math.max(drive.speed, 6), ga.chain)]);
          return 'dash';
        }
      }
    }
    // Air intercept: one impulse onto a ballistic arc that reaches the victim on time.
    const ix = (target.x - cur.x) / tau;
    const iy = (target.y + 0.15 - cur.y + (GRAV * tau * tau) / 2) / tau;
    if (Math.abs(ix) > 20 || iy > JUMP_V + 1 || iy < -26 * LIFT) return null;
    const hit = sweep(near, cur.x, cur.y + 0.001, ix, iy, GRAV, tau + 1.2);
    if (hit && hit.t < tau - 0.04 && !(hit.type === 'top' && hit.t > tau * 0.7)) return null;
    let move: Move = iy < -3 ? (Math.abs(ix) < 4 && cur.y - fy > 1.5 ? 'plunge' : 'dive') : cur.grounded ? 'jump' : iy > 2 ? 'double' : 'dash';
    if (weight >= 3 && move === 'dive' && cur.y - fy > 2) move = 'plunge';
    const out: Seg[] = [];
    if (hit && hit.type === 'top') {
      out.push({ move, kind: 'air', dur: hit.t, x0: cur.x, y0: cur.y + 0.001, vx: ix, vy: iy, g: GRAV, spin0: 0, spin1: 0, strike: id });
      out.push(...finishOn([], hit, Math.max(ix, 3), iy - GRAV * hit.t));
    } else {
      // Contact in the air; follow through on the same arc until it lands.
      const land = sweep(near, cur.x, cur.y + 0.001, ix, iy, GRAV, 3);
      if (!land || land.type !== 'top') return null;
      out.push({ move, kind: 'air', dur: land.t, x0: cur.x, y0: cur.y + 0.001, vx: ix, vy: iy, g: GRAV, spin0: 0, spin1: 0, strike: id });
      out.push(...finishOn([], land, Math.max(ix, 3), iy - GRAV * land.t));
    }
    if (!shortOf(out)) return null;
    splice(out);
    history.push(move);
    return move;
  }

  function knock(kind: 'clipped' | 'hurt' = 'clipped', dir = -1) {
    const cur = poseAt();
    const near = solidsNear(cur.x - 6, cur.x + 4);
    const hurt = kind === 'hurt';
    const tries = hurt
      ? [
          [dir * HURT_VX, HURT_VY],
          [dir * HURT_VX * 0.5, HURT_VY * 0.8],
          [0, HURT_VY * 0.7],
        ]
      : [
          [-3.5, 8.1 * LIFT],
          [-1.5, 5.8 * LIFT],
          [0, 4.65 * LIFT],
        ];
    for (const [vx, vy] of tries) {
      const hit = sweep(near, cur.x, cur.y + 0.001, vx, vy, GRAV, 1.6);
      if (!hit || hit.type !== 'top') continue;
      const out: Seg[] = [{ move: 'fall', kind: 'air', dur: hit.t, x0: cur.x, y0: cur.y + 0.001, vx, vy, g: GRAV, spin0: 0, spin1: hurt ? 0 : -TAU, sa: 0, sb: 1, slop: kind, ...(hurt ? { slopDir: dir } : {}) }];
      if (hurt) out.push({ ...groundSeg('land', hit.solid, hit.x, 0, HURT_STAGGER), slop: 'hurt', slopDir: dir });
      else out.push(groundSeg('roll', hit.solid, hit.x, Math.min(2, Math.max(0, hit.solid.x1 - HALF - hit.x) / 0.3), 0.3, 0));
      out.push(openRun(hit.solid, Math.min(hit.solid.x1, hit.x + 0.6), 2));
      splice(out);
      return;
    }
  }

  function dodge(kind: 'hop' | 'roll'): boolean {
    const cur = poseAt();
    const s = segs[0];
    // (from a run, a dash or a slide: a slide is already under a volley)
    if (!cur.grounded || !s || s.kind !== 'ground' || (s.move !== 'run' && s.move !== 'dash' && s.move !== 'slide')) return false;
    if (kind === 'roll' && s.move === 'slide') return true;
    // (held by something in the road: he answers on the spot)
    const left = drive.halt && cur.x <= drive.halt.x + 0.02 ? Math.max(0, drive.halt.x - cur.x) : Infinity;
    const v = Math.min(clamp(Math.abs(gv), 3, 9), left / 0.6);
    if (kind === 'roll') {
      const surf = surfIn(s.chain ?? [s.surf!], cur.x);
      const dur = 0.4;
      const room = Math.min(surf.x1 - HALF - cur.x, left);
      if (room < 1) return false;
      const vx = Math.min(v * 1.1, room / dur);
      splice([groundSeg('roll', surf, cur.x, vx, dur, TAU), openRun(surf, cur.x + vx * dur, vx)]);
      return true;
    }
    const vy = GRAV * 0.27;
    const hit = sweep(solidsNear(cur.x - 1, cur.x + 8), cur.x, cur.y + 0.001, v, vy, GRAV, 1.2);
    if (!hit || hit.type !== 'top') return false;
    splice(finishOn([{ move: 'jump', kind: 'air', dur: hit.t, x0: cur.x, y0: cur.y + 0.001, vx: v, vy, g: GRAV, spin0: 0, spin1: 0, sa: 0, sb: 1 }], hit, v, vy - GRAV * hit.t));
    return true;
  }

  return {
    step(t, d) {
      drive = d;
      if (!segs.length) reset(t, d.nominal, d.speed);
      if (t < now) t = now; // the presentation clock never runs backwards
      const dt = t - now;
      extend();
      advance(t);
      extend();
      poseAt();
      unstick(t, dt);
      const p = poseAt();
      lean += (leanTarget - lean) * (1 - Math.exp(-10 * dt));
      p.lean = lean;
      return p;
    },
    pose: () => last,
    footing(x) {
      const g = footingAt(x);
      if (g < 0) return null;
      const s = segs[g];
      const fx = g === 0 && s.elastic ? gx : s.x0;
      return { x: fx, y: topAt(surfIn(s.chain ?? [s.surf!], fx), fx) };
    },
    replan(x) {
      const g = footingAt(x);
      if (g < 0) return;
      const s = segs[g];
      const fx = g === 0 ? gx : s.x0;
      const old = surfIn(s.chain ?? [s.surf!], fx);
      const here = level.solids(fx - 0.05, fx + 0.05);
      const surf = here.find((q) => q.id === old.id) ?? here.find((q) => Math.abs(topAt(q, fx) - topAt(old, fx)) < 0.05) ?? old;
      segs = [...segs.slice(0, g), { ...s, surf, chain: undefined, xEnd: Infinity }];
      stuckS = 0;
    },
    predict,
    landing() {
      let ts = t0;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const d = durOf(s, i === 0);
        if (s.kind === 'ground' && (i > 0 || segs[0].kind !== 'ground')) {
          const x = i === 0 ? gx : s.x0;
          return { x, y: topAt(surfIn(s.chain ?? [s.surf!], x), x), t: ts };
        }
        ts += d;
      }
      return null;
    },
    attack,
    knock,
    dodge,
    reset,
    get plan() {
      return segs;
    },
    get t() {
      return now;
    },
  };
}
