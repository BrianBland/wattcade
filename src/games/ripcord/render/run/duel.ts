// Boss rooms (owner: Run): how the hero fights inside one. The road's choreographer runs a level to the right; here
// the ground stands still and he works a giant's front: he presses, hops back and leaps in, dashes, kicks off the wall
// behind him, answers its slams, and dives under it when it leaps over him. Everything is in the room's LOCAL space (the
// boss is always toward +x; run/arena.ts mirrors the picture when the fight runs left), and most moves are measured from
// `home`, the spot his blade reaches it from, so they travel with the boss as it is driven. Pure and deterministic.
import type { Choreo } from './choreo';
import { clamp, fr, hash } from './physics';
import { GRAV, LIFT } from './tune';
import type { HeroPose, Move, SlopKind } from './types';

const TAU = Math.PI * 2;
/** He closes on `home` at most this fast (u/s) while he presses. */
const CLOSE_V = 6.5;
/** Seconds of moves kept planned ahead (the strike planner looks this far). */
const AHEAD_S = 0.9;

/** What the room tells him each frame. */
type DuelIn = {
  /** Where he stands to cut it, and the wall behind him (the least x his feet may reach). */
  home: number;
  wall: number;
  /** The deck. */
  y: number;
  /** 0 = recovery (he mostly presses) … 1 = the hardest work (he is all over it). */
  intensity: number;
  /** Off the cue (0..1): the flourishes stop and he staggers. */
  slop: number;
  /** A blow is coming: he keeps his feet, ready to answer it. */
  brace?: boolean;
};

type Leg = {
  move: Move;
  T: number;
  /** Offsets from `home`, or room x when `abs`. */
  x0: number;
  x1: number;
  abs?: boolean;
  /** Presses: he follows `home` on his feet. */
  hold?: boolean;
  /** Ballistic: height above the deck and speed at the start (GRAV pulls him down). */
  air?: boolean;
  y0?: number;
  vy?: number;
  spin?: number;
  slop?: SlopKind;
  dir?: number;
};

export type Duel = Pick<Choreo, 'step' | 'pose' | 'predict' | 'landing' | 'attack' | 'dodge' | 'knock'> & {
  aim(d: DuelIn): void;
  /** Take over from the run (or from nowhere): he charges to his mark. */
  enter(t: number, from: HeroPose): void;
  /** Dive under the boss as it leaps over: along the deck to room x `to` within `T` s. */
  cross(to: number, T: number): void;
  /** Reflect about room x `c` (the fight turned round). */
  mirror(c: number): void;
};

/** Air time of a hop `h` high (u), and its take-off speed. */
const airS = (h: number) => 2 * Math.sqrt((2 * h) / GRAV);
const airV = (h: number) => Math.sqrt(2 * GRAV * h);
const hop = (x0: number, x1: number, h: number, move: Move = 'jump', spin = 0): Leg => ({ move, T: airS(h), x0, x1, air: true, y0: 0, vy: airV(h), spin });
const go = (move: Move, x0: number, x1: number, T: number, spin = 0): Leg => ({ move, T, x0, x1, spin });
const press = (T: number): Leg => ({ move: 'run', T, x0: 0, x1: 0, hold: true });

/** One exchange, from `home` and back to it. `room`: free deck behind him (u); `r`, `q`: its random draws (0..1). */
export function exchange(room: number, intensity: number, slop: number, r: number, q: number): Leg[] {
  // (a rider in recovery watches him work it, not fly around it)
  const wild = clamp(0.25 + 0.75 * intensity, 0, 1) * (slop > 0.3 ? 0 : 1);
  const wait = 0.3 + 0.35 * q + 0.7 * (1 - wild);
  if (r > 0.3 + 0.55 * wild || room < 0.5) return [press(wait + 0.5)];
  const back = Math.min(1.7 + 0.9 * q, room);
  const pick = r / (0.3 + 0.55 * wild);
  // Up its front and down again: the cut lands high.
  if (pick < 0.24 || back < 0.9) return [hop(0, 0.15, 1.7 + 0.7 * q), go('land', 0.15, 0.1, 0.1), press(wait)];
  const out = [hop(0, -back, 0.5), go('land', -back, -back, 0.08)];
  // Off the wall behind him, over the top.
  if (pick < 0.46 && room < 3.4) {
    const h = 1.5,
      rise = 0.24;
    const vy = (h + (GRAV * rise * rise) / 2) / rise,
      kick = 8.6 * LIFT;
    const T = (kick + Math.sqrt(kick * kick + 2 * GRAV * h)) / GRAV;
    return [
      { move: 'jump', T: rise, x0: 0, x1: -room, air: true, y0: 0, vy },
      { move: 'walljump', T, x0: -room, x1: 0.2, air: true, y0: h, vy: kick, spin: TAU },
      go('land', 0.2, 0.1, 0.1),
      press(wait),
    ];
  }
  if (pick < 0.7) return [...out, hop(-back, 0.2, 2.1 + 0.4 * q, 'flip', q < 0.5 ? TAU : 0), go('land', 0.2, 0.1, 0.1), press(wait)];
  if (pick < 0.88) return [...out, go('dash', -back, 0.25, 0.15), press(wait)];
  return [...out, go('roll', -back, 0, 0.32, TAU), press(wait)];
}

export function createDuel(seed: number): Duel {
  let aimed: DuelIn = { home: 0, wall: 0, y: 0, intensity: 0, slop: 0 };
  let legs: Leg[] = [];
  let now = 0,
    /** When the first leg began, and how many exchanges have been planned. */
    t0 = 0,
    n = 0,
    lean = 0,
    /** His x while he presses. */
    hx = 0,
    stumbled = -Infinity;
  let last: HeroPose = { x: 0, y: 0, vx: 0, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };

  const X = (l: Leg, x: number) => Math.max(aimed.wall, l.abs ? x : aimed.home + x);
  const chase = (x: number, dt: number) => x + clamp(aimed.home - x, -CLOSE_V * dt, CLOSE_V * dt);
  /** Feet and speed `s` seconds into a leg. */
  function at(l: Leg, s: number) {
    const k = clamp(s / l.T, 0, 1);
    const a = X(l, l.x0),
      b = X(l, l.x1);
    if (l.air) {
      const h = (l.y0 ?? 0) + (l.vy ?? 0) * s - (GRAV * s * s) / 2;
      return { x: a + (b - a) * k, y: aimed.y + Math.max(0, h), vx: (b - a) / l.T, vy: (l.vy ?? 0) - GRAV * s };
    }
    // On the ground a burst starts hard and eases out.
    const e = l.move === 'dash' ? 1 - (1 - k) * (1 - k) : k;
    const v = l.move === 'dash' ? 2 * (1 - k) : 1;
    return { x: a + (b - a) * e, y: aimed.y, vx: ((b - a) / l.T) * v, vy: 0 };
  }
  function plan() {
    let ends = t0;
    for (const l of legs) ends += l.T;
    for (let guard = 0; ends - now < AHEAD_S && guard < 8; guard++) {
      n++;
      const next = aimed.brace ? [press(0.25)] : exchange(aimed.home - aimed.wall, aimed.intensity, aimed.slop, hash(seed + n, 1), hash(seed + n, 2));
      legs.push(...next);
      for (const l of next) ends += l.T;
    }
  }
  function advance(t: number) {
    const dt = t - now;
    if (legs[0]?.hold) hx = chase(hx, dt);
    now = t;
    while (legs.length > 1 && now - t0 >= legs[0].T - 1e-9) {
      const done = legs.shift()!;
      t0 += done.T;
      if (!done.hold) hx = X(done, done.x1);
      // (a press ends where he got to: the next move starts from there)
      else if (!legs[0].abs && !legs[0].hold) legs[0] = { ...legs[0], x0: hx - aimed.home };
    }
  }
  /** Play these now, then plan on. */
  function cut(next: Leg[]) {
    legs = next;
    t0 = now;
  }
  const off = () => last.x - aimed.home;

  function pose(dt: number): HeroPose {
    const l = legs[0];
    if (!l) return last;
    const s = Math.max(0, now - t0);
    let x: number, y: number, vx: number, vy: number;
    if (l.hold) {
      vx = dt > 0 ? (hx - last.x) / dt : 0;
      if (Math.abs(vx) > CLOSE_V * 1.5) vx = 0;
      x = hx;
      y = aimed.y;
      vy = 0;
    } else ({ x, y, vx, vy } = at(l, s));
    let move = l.move;
    // A flying leg reads as its phases: the take-off, then the fall (a somersault keeps its spin through both).
    if (l.air && (move === 'jump' || move === 'flip') && !l.spin) move = vy > 0 ? 'jump' : 'fall';
    const k = clamp(s / l.T, 0, 1);
    const target = l.air ? clamp(vy / 60, -0.25, 0.2) : l.hold ? 0.05 + clamp(vx / 40, -0.1, 0.2) : move === 'land' ? -0.12 : clamp(Math.abs(vx) / 40, 0, 0.3);
    lean += (target - lean) * (1 - Math.exp(-10 * dt));
    const after = legs[1];
    last = {
      x,
      y,
      vx,
      vy,
      move,
      moveT: l.hold ? fr(s * 1.6) : k,
      moveS: s,
      grounded: !l.air,
      lean,
      spin: (l.spin ?? 0) * (l.air ? clamp((k - 0.12) / 0.76, 0, 1) : k),
      // He keeps his eyes on it: only a sprint along the room turns him.
      face: l.abs && vx < -0.5 ? -1 : 1,
      ...(after ? { next: { move: after.move, inS: Math.max(0, l.T - s) } } : {}),
      ...(l.slop ? { slop: { kind: l.slop, k: l.air ? 1 : 1 - k, ...(l.dir ? { dir: l.dir } : {}) } } : {}),
    };
    return last;
  }

  const duel: Duel = {
    aim(d) {
      // It draws back: whatever he had planned past the move he is in is dropped, so he is on his feet for the blow.
      if (d.brace && !aimed.brace && legs.length) {
        const last = legs.findIndex((l) => !l.air);
        if (last >= 0) legs = [...legs.slice(0, last + 1), press(0.25)];
      }
      aimed = d;
    },
    enter(t, from) {
      now = t;
      last = { ...from, y: aimed.y, grounded: true };
      hx = from.x;
      lean = from.lean;
      const far = aimed.home - from.x;
      cut(far > 0.6 ? [{ ...go(far > 3 ? 'sprint' : 'run', from.x, aimed.home, far / Math.max(8.5, from.vx)), abs: true }, press(0.3)] : [press(0.4)]);
      plan();
    },
    step(t) {
      const dt = Math.max(0, t - now);
      if (!legs.length) duel.enter(t, last);
      advance(Math.max(now, t));
      // Off the cue he loses his feet now and then instead of flying in.
      if (aimed.slop > 0.5 && legs[0]?.hold && now - stumbled > 3) {
        stumbled = now;
        cut([{ ...go('land', off(), off() - 0.25, 0.32), slop: 'stumble' }, press(0.6)]);
      }
      plan();
      return pose(dt);
    },
    pose: () => last,
    predict(t) {
      let ts = t0;
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        if (t <= ts + l.T || i === legs.length - 1) {
          if (l.hold) return { x: chase(i ? aimed.home : hx, Math.max(0, t - Math.max(ts, now))), y: aimed.y, grounded: true };
          const p = at(l, clamp(t - ts, 0, l.T));
          return { x: p.x, y: p.y, grounded: !l.air };
        }
        ts += l.T;
      }
      return { x: last.x, y: last.y, grounded: last.grounded };
    },
    landing() {
      if (last.grounded) return { x: last.x, y: aimed.y };
      for (const l of legs) {
        if (!l.air || (legs[legs.indexOf(l) + 1] && !legs[legs.indexOf(l) + 1].air)) return { x: X(l, l.x1), y: aimed.y };
      }
      return null;
    },
    /** (His swings meet it from where he is: nothing bends his moves.) */
    attack: () => {},
    dodge(kind) {
      const l = legs[0];
      if (!last.grounded || !l || l.abs) return false;
      const x = off(),
        room = Math.max(0, last.x - aimed.wall);
      if (kind === 'hop') cut([hop(x, x - Math.min(0.35, room), 2), go('land', x - Math.min(0.35, room), x, 0.1), press(0.35)]);
      else {
        const b = Math.min(2, room);
        // (out from under it, down till it has landed, then in; cornered he dives in under it instead of back)
        cut(b > 0.7 ? [go('roll', x, x - b, 0.32, -TAU), go('land', x - b, x - b, 0.2), go('dash', x - b, 0, 0.16), press(0.35)] : [go('roll', x, x + 0.5, 0.34, TAU), press(0.35)]);
      }
      plan();
      return true;
    },
    knock(kind = 'clipped', dir = -1) {
      // (struck from behind he is thrown at the boss: a short stagger, never through it)
      const x = off(),
        b = dir > 0 ? -0.4 : Math.min(kind === 'hurt' ? 2.4 : 1.7, Math.max(0, last.x - aimed.wall));
      const up = kind === 'hurt' ? 0.8 : 0.9;
      const h = Math.max(0, last.y - aimed.y);
      const vy = airV(up);
      const T = (vy + Math.sqrt(vy * vy + 2 * GRAV * h)) / GRAV;
      cut([
        { move: 'fall', T, x0: x, x1: x - b, air: true, y0: h, vy, spin: kind === 'hurt' ? 0 : -TAU, slop: kind, dir },
        kind === 'hurt' ? { ...go('land', x - b, x - b, 0.34), slop: 'hurt', dir } : go('roll', x - b, x - b + 0.4, 0.3),
        go('dash', kind === 'hurt' ? x - b : x - b + 0.4, 0, 0.2),
        press(0.4),
      ]);
      plan();
    },
    cross(to, T) {
      // Down out of whatever he was doing, a roll under it, then flat out to his new mark.
      const x = last.x,
        d = to - x,
        s = Math.sign(d) || 1;
      const h = Math.max(0, last.y - aimed.y);
      const drop = h > 0.05 ? Math.sqrt((2 * h) / GRAV) : 0;
      const roll = Math.min(0.34, (T - drop) * 0.5),
        reach = x + s * Math.min(Math.abs(d), 2.4);
      const out: Leg[] = [];
      if (drop) out.push({ move: 'fall', T: drop, x0: x, x1: x, abs: true, air: true, y0: h, vy: 0 });
      out.push({ ...go('roll', x, reach, roll, TAU), abs: true });
      if (Math.abs(to - reach) > 0.05) out.push({ ...go('sprint', reach, to, Math.max(0.12, T - drop - roll)), abs: true });
      cut(out);
      // (then he turns: by then the room is mirrored and `home` is where he stands)
      legs.push(press(0.35));
    },
    mirror(c) {
      const m = (x: number) => 2 * c - x;
      legs = legs.map((l) => (l.abs ? { ...l, x0: m(l.x0), x1: m(l.x1) } : l));
      hx = m(hx);
      last = { ...last, x: m(last.x), vx: -last.vx };
    },
  };
  return duel;
}
